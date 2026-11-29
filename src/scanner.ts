/**
 * Recorre la carpeta del proyecto como el explorador nativo: muestra todos los archivos y
 * carpetas (solo respeta files.exclude). Las carpetas pesadas (node_modules, dist…) aparecen
 * en el árbol pero su contenido se lee al abrirlas, y sus imports no se analizan.
 *
 * El análisis de imports corre en un hilo aparte (analyzer.worker.ts) para no ocupar el
 * proceso de extensiones de VS Code, que comparten todas las extensiones.
 */
import * as vscode from 'vscode';
import * as path from 'path';
import { Worker } from 'worker_threads';
import { globToRegex } from './graph';
import { Analyzer, shouldParse, type BuildInput, type GraphData } from './analyzer';

export type { GraphData } from './analyzer';

const MAX_PARSE_BYTES = 512 * 1024;

interface DirInfo { lazy: boolean; heavy: boolean }

/** Habla con el analizador: en un hilo aparte si el proyecto está en disco, o en el mismo proceso si no. */
class AnalyzerClient {
  private worker?: Worker;
  private local?: Analyzer;
  private seq = 0;
  private waiting = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  readonly mode: 'worker thread' | 'extension host';

  constructor(folder: vscode.WorkspaceFolder) {
    if (folder.uri.scheme === 'file') {
      try {
        this.worker = new Worker(path.join(__dirname, 'analyzer.worker.js'), { workerData: { root: folder.uri.fsPath } });
        this.worker.on('message', (m: { id: number; result?: unknown; error?: string }) => {
          const w = this.waiting.get(m.id); if (!w) return;
          this.waiting.delete(m.id);
          if (m.error) w.reject(new Error(m.error)); else w.resolve(m.result);
        });
        this.worker.on('error', err => { for (const w of this.waiting.values()) w.reject(err); this.waiting.clear(); });
      } catch { this.worker = undefined; }
    }
    if (!this.worker) {
      const decoder = new TextDecoder('utf-8');
      this.local = new Analyzer(async rel => {
        try {
          const bytes = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(folder.uri, ...rel.split('/')));
          return bytes.byteLength > MAX_PARSE_BYTES ? undefined : decoder.decode(bytes);
        } catch { return undefined; }
      });
    }
    this.mode = this.worker ? 'worker thread' : 'extension host';
  }

  private call<T>(op: string, extra: Record<string, unknown> = {}): Promise<T> {
    if (this.local) {
      switch (op) {
        case 'config': return this.local.loadConfig() as Promise<any>;
        case 'parse': return this.local.parse(extra.paths as string[]) as Promise<any>;
        case 'remove': this.local.remove(extra.paths as string[]); return Promise.resolve(undefined as any);
        case 'build': return Promise.resolve(this.local.build(extra.input as BuildInput) as any);
      }
    }
    const id = ++this.seq;
    return new Promise<T>((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.worker!.postMessage({ id, op, ...extra });
    });
  }

  loadConfig() { return this.call<void>('config'); }
  parse(paths: string[]) { return paths.length ? this.call<boolean>('parse', { paths }) : Promise.resolve(false); }
  remove(paths: string[]) { return paths.length ? this.call<void>('remove', { paths }) : Promise.resolve(); }
  build(input: BuildInput) { return this.call<GraphData>('build', { input }); }

  dispose() {
    void this.worker?.terminate();
    for (const w of this.waiting.values()) w.reject(new Error('cancelado'));
    this.waiting.clear();
  }
}

export class ProjectScanner {
  private files = new Set<string>();
  private dirs = new Map<string, DirInfo>();
  private truncated = false;
  private ignore: RegExp[] = [];
  private heavyNames = new Set<string>();
  private analyzer: AnalyzerClient;
  parsedAll = false;

  constructor(readonly folder: vscode.WorkspaceFolder) {
    this.loadSettings();
    this.analyzer = new AnalyzerClient(folder);
  }

  get fileCount() { return this.files.size; }
  /** Carpetas y archivos del árbol (para las decoraciones de Git). */
  listPaths() { return { dirs: [...this.dirs.keys()], files: [...this.files] }; }
  get analyzerMode() { return this.analyzer.mode; }

  dispose() { this.analyzer.dispose(); }

  rel(uri: vscode.Uri): string | undefined {
    const base = this.folder.uri.path.replace(/\/$/, '') + '/';
    if (uri.scheme !== this.folder.uri.scheme) return undefined;
    // Windows: la letra de unidad puede venir en mayúscula o minúscula
    if (uri.path.toLowerCase().startsWith(base.toLowerCase())) return uri.path.slice(base.length);
    return undefined;
  }

  uriOf(rel: string): vscode.Uri {
    return vscode.Uri.joinPath(this.folder.uri, ...rel.split('/'));
  }

  private loadSettings() {
    const filesExclude = vscode.workspace.getConfiguration('files', this.folder.uri).get<Record<string, unknown>>('exclude') ?? {};
    this.ignore = Object.entries(filesExclude).filter(([, v]) => v === true).map(([k]) => globToRegex(k));
    this.heavyNames = new Set(vscode.workspace.getConfiguration('glowpath').get<string[]>('lazyFolders') ?? []);
  }

  /** Igual que el explorador nativo: solo se ocultan las rutas de files.exclude. */
  private isHidden(rel: string): boolean {
    return this.ignore.some(re => re.test(rel));
  }

  private parentOf(rel: string) { const i = rel.lastIndexOf('/'); return i < 0 ? '' : rel.slice(0, i); }

  /** Dentro de una carpeta pesada (node_modules, dist…): se muestra, pero no se analiza. */
  private underHeavy(rel: string): boolean {
    for (let d = this.parentOf(rel); d; d = this.parentOf(d)) if (this.dirs.get(d)?.heavy) return true;
    return false;
  }

  private toParse(files: Iterable<string>): string[] {
    return [...files].filter(f => shouldParse(f) && !this.underHeavy(f));
  }

  /** Para el FileSystemWatcher: ignora lo que está dentro de carpetas sin cargar o pesadas. */
  ignoresEvent(rel: string): boolean {
    if (this.isHidden(rel)) return true;
    for (let d = this.parentOf(rel); d; d = this.parentOf(d)) {
      const info = this.dirs.get(d);
      if (!info || info.lazy || info.heavy) return true;
    }
    return false;
  }

  /** Fase 1 (rápida): recorre las carpetas para pintar el árbol cuanto antes. */
  async listFiles(token?: vscode.CancellationToken): Promise<void> {
    this.loadSettings();
    this.files.clear(); this.dirs.clear();
    this.parsedAll = false; this.truncated = false;
    const budget = { left: vscode.workspace.getConfiguration('glowpath').get<number>('maxFiles') ?? 10000 };
    await this.walk([''], budget, token);
  }

  /** Fase 2: lee los imports en el hilo aparte. */
  async parseAll(token?: vscode.CancellationToken): Promise<void> {
    await this.analyzer.loadConfig();
    if (token?.isCancellationRequested) return;
    await this.analyzer.parse(this.toParse(this.files));
    this.parsedAll = !token?.isCancellationRequested;
  }

  /** Recorre en anchura. Las carpetas pesadas, los enlaces y lo que exceda el límite quedan para cargarse al abrirlos. */
  private async walk(start: string[], budget: { left: number }, token?: vscode.CancellationToken) {
    const queue = [...start];
    let active = 0;
    await new Promise<void>(resolve => {
      const pump = () => {
        if (token?.isCancellationRequested) { if (!active) resolve(); return; }
        while (active < 24 && queue.length) {
          const dir = queue.shift()!;
          // Sin presupuesto: la carpeta se queda en el árbol y se carga al abrirla.
          if (budget.left <= 0) { this.truncated = true; continue; }
          active++;
          this.readDir(dir, true, budget).then(subdirs => {
            for (const s of subdirs) queue.push(s);
          }).finally(() => { active--; pump(); });
        }
        if (!active && !queue.length) resolve();
      };
      pump();
    });
  }

  /** Lee una carpeta (un nivel). Devuelve las subcarpetas que hay que seguir recorriendo. */
  private async readDir(dir: string, recurse: boolean, budget?: { left: number }): Promise<string[]> {
    let entries: [string, vscode.FileType][];
    try { entries = await vscode.workspace.fs.readDirectory(dir ? this.uriOf(dir) : this.folder.uri); }
    catch { return []; }
    if (dir) this.dirs.set(dir, { lazy: false, heavy: this.dirs.get(dir)?.heavy ?? this.heavyNames.has(dir.slice(dir.lastIndexOf('/') + 1)) });
    const next: string[] = [];
    for (const [name, type] of entries) {
      const rel = dir ? `${dir}/${name}` : name;
      if (this.isHidden(rel)) continue;
      const isLink = (type & vscode.FileType.SymbolicLink) !== 0;
      if (type & vscode.FileType.Directory) {
        // Los enlaces se tratan como carpetas pesadas: un nivel cada vez, para no caer en ciclos.
        const heavy = this.heavyNames.has(name) || isLink;
        if (!this.dirs.has(rel)) this.dirs.set(rel, { lazy: true, heavy });
        if (recurse && !heavy && !this.underHeavy(rel)) next.push(rel);
      } else {
        this.files.add(rel);
        if (budget) budget.left--;
      }
    }
    return next;
  }

  /** Abre una carpeta que se carga bajo demanda. */
  async loadDir(dir: string): Promise<boolean> {
    const info = this.dirs.get(dir);
    if (!info || !info.lazy) return false;
    const shallow = info.heavy || this.underHeavy(dir);
    // Pesada: un nivel cada vez. Normal (pendiente por el límite): se carga entera y se analiza.
    const subdirs = await this.readDir(dir, !shallow);
    if (!shallow) {
      await this.walk(subdirs, { left: Number.MAX_SAFE_INTEGER });
      await this.analyzer.parse(this.toParse([...this.files].filter(f => f.startsWith(dir + '/'))));
    }
    return true;
  }

  /** Aplica cambios del FileSystemWatcher. Devuelve true si algo cambió. */
  async applyChanges(changed: Set<string>, created: Set<string>, deleted: Set<string>): Promise<boolean> {
    let dirty = false;
    const removed: string[] = [];
    for (const d of deleted) {
      const pre = d + '/';
      if (this.files.delete(d)) { dirty = true; removed.push(d); }
      for (const f of [...this.files]) if (f.startsWith(pre)) { this.files.delete(f); removed.push(f); dirty = true; }
      for (const k of [...this.dirs.keys()]) if (k === d || k.startsWith(pre)) { this.dirs.delete(k); dirty = true; }
    }
    await this.analyzer.remove(removed);
    const toParse: string[] = [];
    for (const c of created) {
      if (this.files.has(c) || this.dirs.has(c)) continue;
      let stat: vscode.FileStat;
      try { stat = await vscode.workspace.fs.stat(this.uriOf(c)); } catch { continue; }
      for (let p = this.parentOf(c); p && !this.dirs.has(p); p = this.parentOf(p)) this.dirs.set(p, { lazy: false, heavy: false });
      const name = c.slice(c.lastIndexOf('/') + 1);
      if (stat.type & vscode.FileType.Directory) {
        const heavy = this.heavyNames.has(name);
        this.dirs.set(c, { lazy: true, heavy });
        if (!heavy && !this.underHeavy(c)) { const subdirs = await this.readDir(c, true); await this.walk(subdirs, { left: Number.MAX_SAFE_INTEGER }); }
        toParse.push(...this.toParse([...this.files].filter(f => f.startsWith(c + '/'))));
      } else {
        this.files.add(c);
        toParse.push(...this.toParse([c]));
      }
      dirty = true;
    }
    if (await this.analyzer.parse(toParse)) dirty = true;
    const edited = this.toParse([...changed].filter(c => this.files.has(c)));
    if (await this.analyzer.parse(edited)) dirty = true;
    if ([...changed, ...created].some(c => /(^|\/)(tsconfig[^/]*|jsconfig[^/]*|package)\.json$/.test(c))) { await this.analyzer.loadConfig(); dirty = true; }
    return dirty;
  }

  build(): Promise<GraphData> {
    const folders: GraphData['folders'] = [...this.dirs.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([d, info]) => [d, info.lazy ? 1 : 0, info.heavy ? 1 : 0]);
    return this.analyzer.build({
      rootName: this.folder.name,
      files: [...this.files],
      folders,
      truncated: this.truncated,
      partial: !this.parsedAll,
      lang: vscode.env.language,
    });
  }
}
