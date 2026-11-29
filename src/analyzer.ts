/**
 * Análisis de imports y construcción del mapa. No depende de VS Code: corre en un hilo
 * aparte (analyzer.worker.ts) para no sumar carga al proceso de extensiones, que comparten
 * todas las extensiones. Si el proyecto no está en disco local, corre en el propio proceso.
 */
import {
  PARSEABLE_EXT, Resolver, aliasFromTsconfig, extOf, extractSpecifiers, findEntries, joinPath,
  leadingComment, parseJsonc, roleOf, shortestParents, type AliasConfig, type Role,
} from './graph';
import { describeDir, describeFile } from './describe';

export interface FileInfo {
  p: string;
  role: Role;
  desc?: string;
  imports: string[];
  external: number;
}

export interface GraphData {
  rootName: string;
  files: FileInfo[];
  /** Todas las carpetas: [ruta, se carga al abrirla (0/1), es pesada (0/1)]. */
  folders: Array<[string, 0 | 1, 0 | 1]>;
  dirs: Record<string, string>;
  entries: string[];
  parents: Record<string, string | null>;
  truncated: boolean;
  partial: boolean;
}

export interface BuildInput {
  rootName: string;
  files: string[];
  folders: GraphData['folders'];
  truncated: boolean;
  partial: boolean;
  /** VS Code display language (descriptions of well-known folders and files). */
  lang?: string;
}

interface Parsed { specs: string[]; comment?: string }

export type ReadFn = (rel: string) => Promise<string | undefined>;

export function shouldParse(rel: string): boolean {
  return PARSEABLE_EXT.has(extOf(rel)) && !/\.min\.(js|css)$/i.test(rel);
}

export class Analyzer {
  private parsed = new Map<string, Parsed>();
  private alias: AliasConfig = { paths: [] };
  private pkg: any;

  constructor(private read: ReadFn) {}

  /**
   * Lee los alias de rutas (paths/baseUrl) como TypeScript: sigue "references" (plantilla de
   * Vite: tsconfig.json → tsconfig.app.json / tsconfig.node.json) y "extends" con rutas relativas.
   */
  async loadConfig(): Promise<void> {
    const alias: AliasConfig = { paths: [] };
    const seen = new Set<string>();
    const dirOf = (p: string) => { const i = p.lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i); };
    const asConfigFile = (p: string) => /\.json$/i.test(p) ? p : `${p}/tsconfig.json`;
    const visit = async (rel: string, depth: number): Promise<boolean> => {
      if (seen.has(rel) || depth > 6) return false;
      seen.add(rel);
      const text = await this.read(rel);
      if (text == null) return false;
      let json: any;
      try { json = parseJsonc(text); } catch { return false; } // tsconfig inválido: se ignora
      const dir = dirOf(rel);
      // "extends" relativo: sus alias se resuelven respecto a su propia carpeta, como en TypeScript.
      const ext = typeof json.extends === 'string' ? [json.extends] : Array.isArray(json.extends) ? json.extends : [];
      for (const e of ext) if (typeof e === 'string' && e.startsWith('.')) {
        const p = joinPath(dir, e);
        if (p != null) await visit(/\.json$/i.test(p) ? p : `${p}.json`, depth + 1);
      }
      const own = aliasFromTsconfig(json, dir);
      // Los alias del propio archivo tienen prioridad sobre los heredados.
      alias.paths.unshift(...own.paths);
      if (own.baseUrl != null) alias.baseUrl = own.baseUrl;
      for (const r of Array.isArray(json.references) ? json.references : []) {
        const p = typeof r?.path === 'string' ? joinPath(dir, r.path) : null;
        if (p != null) await visit(asConfigFile(p), depth + 1);
      }
      return true;
    };
    if (!(await visit('tsconfig.json', 0))) await visit('jsconfig.json', 0);
    this.alias = alias;

    this.pkg = undefined;
    const pkg = await this.read('package.json');
    if (pkg != null) { try { this.pkg = JSON.parse(pkg); } catch { /* ignorado */ } }
  }

  /** Lee los imports de los archivos indicados. Devuelve true si alguno cambió. */
  async parse(paths: string[], concurrency = 32): Promise<boolean> {
    let changed = false, i = 0;
    const worker = async () => {
      while (i < paths.length) {
        const rel = paths[i++];
        const before = this.parsed.get(rel);
        const text = await this.read(rel);
        const next: Parsed = text == null ? { specs: [] } : { specs: extractSpecifiers(text, rel), comment: leadingComment(text, rel) };
        this.parsed.set(rel, next);
        if (!before || before.comment !== next.comment || before.specs.join('\n') !== next.specs.join('\n')) changed = true;
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, paths.length) }, worker));
    return changed;
  }

  remove(paths: string[]): void {
    for (const p of paths) this.parsed.delete(p);
  }

  build(input: BuildInput): GraphData {
    const fileList = input.files.slice().sort();
    const fileSet = new Set(fileList);
    const heavyDirs = input.folders.filter(f => f[2]).map(f => f[0] + '/');
    const underHeavy = (p: string) => heavyDirs.some(d => p.startsWith(d));
    const resolver = new Resolver(fileSet, this.alias);
    const imports = new Map<string, string[]>();
    const importedBy = new Map<string, string[]>();
    const external = new Map<string, number>();
    for (const f of fileList) {
      const specs = this.parsed.get(f)?.specs ?? [];
      if (!specs.length) continue;
      const out = new Set<string>();
      let ext = 0;
      for (const s of specs) {
        const r = resolver.resolve(s, f);
        if (r && r !== f && !underHeavy(r)) out.add(r);
        else if (!r && !s.startsWith('.') && !s.startsWith('py:.')) ext++;
      }
      imports.set(f, [...out]);
      external.set(f, ext);
      for (const t of out) { if (!importedBy.has(t)) importedBy.set(t, []); importedBy.get(t)!.push(f); }
    }
    const ownFiles = heavyDirs.length ? fileList.filter(f => !underHeavy(f)) : fileList;
    const entries = findEntries(ownFiles, importedBy, imports, this.pkg);
    const parents = shortestParents(entries, imports);

    const dirs: Record<string, string> = {};
    for (const [d] of input.folders) {
      const desc = describeDir(d.slice(d.lastIndexOf("/") + 1), input.lang);
      if (desc) dirs[d] = desc;
    }
    return {
      rootName: input.rootName,
      partial: input.partial,
      truncated: input.truncated,
      entries,
      parents,
      dirs,
      folders: input.folders,
      files: fileList.map(p => ({
        p,
        role: roleOf(p),
        desc: this.parsed.get(p)?.comment ?? describeFile(p.slice(p.lastIndexOf("/") + 1), input.lang),
        imports: imports.get(p) ?? [],
        external: external.get(p) ?? 0,
      })),
    };
  }
}
