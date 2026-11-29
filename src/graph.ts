/**
 * Análisis de imports sin dependencias de VS Code: extrae los specifiers de cada
 * archivo, los resuelve a rutas del proyecto y detecta puntos de entrada.
 * Todas las rutas son relativas a la raíz del proyecto y usan "/".
 */

export type Role = 'code' | 'test' | 'config' | 'style' | 'docs' | 'asset' | 'other';

const JS_EXT = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts', '.vue', '.svelte'];
const STYLE_EXT = ['.css', '.scss', '.sass', '.less'];
const RESOLVE_EXT = [...JS_EXT, ...STYLE_EXT, '.json', '.d.ts'];
const ASSET_EXT = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.svg', '.ico', '.bmp', '.mp4', '.webm', '.mp3', '.wav', '.woff', '.woff2', '.ttf', '.otf', '.eot', '.pdf'];
const DOC_EXT = ['.md', '.mdx', '.txt', '.rst', '.adoc'];
const CONFIG_EXT = ['.json', '.jsonc', '.yml', '.yaml', '.toml', '.ini', '.cfg', '.lock', '.env', '.xml', '.properties'];

export const PARSEABLE_EXT = new Set([...JS_EXT, ...STYLE_EXT, '.html', '.htm', '.py']);

export function extOf(p: string): string {
  const base = p.slice(p.lastIndexOf('/') + 1);
  if (base.endsWith('.d.ts')) return '.d.ts';
  const i = base.lastIndexOf('.');
  return i <= 0 ? '' : base.slice(i).toLowerCase();
}
const dirname = (p: string) => { const i = p.lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i); };
const basename = (p: string) => p.slice(p.lastIndexOf('/') + 1);

/** Une y normaliza segmentos ("a/b", "../c" → "a/c"). Devuelve null si se sale de la raíz. */
export function joinPath(base: string, rel: string): string | null {
  const out: string[] = base ? base.split('/') : [];
  for (const seg of rel.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') { if (!out.length) return null; out.pop(); }
    else out.push(seg);
  }
  return out.join('/');
}

export function roleOf(p: string): Role {
  const lower = p.toLowerCase();
  const name = basename(lower);
  const ext = extOf(lower);
  if (/(^|\/)(__tests__|tests?|spec|e2e|cypress)\//.test(lower) || /[._-](test|spec)\.[a-z]+$/.test(name)) return 'test';
  if (STYLE_EXT.includes(ext)) return 'style';
  if (ASSET_EXT.includes(ext)) return 'asset';
  if (DOC_EXT.includes(ext) || /^(license|licence|changelog|authors|contributing)(\.|$)/.test(name)) return 'docs';
  if (
    name.startsWith('.') || CONFIG_EXT.includes(ext) || ext === '.d.ts' ||
    /\.(config|conf|rc)\.[a-z]+$/.test(name) || /^(dockerfile|makefile|procfile)$/.test(name)
  ) return ext === '.d.ts' ? 'code' : 'config';
  if (JS_EXT.includes(ext) || ['.html', '.htm', '.py', '.go', '.rs', '.java', '.kt', '.rb', '.php', '.cs', '.c', '.cpp', '.h', '.swift', '.dart', '.sh', '.ps1'].includes(ext)) return 'code';
  return 'other';
}

/* ---------------- extracción de specifiers ---------------- */

function stripJsComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/^\s*\/\/.*$/gm, ' ');
}

export function extractSpecifiers(text: string, path: string): string[] {
  const ext = extOf(path);
  const out = new Set<string>();
  const add = (s: string | undefined) => { if (s && s.length < 300) out.add(s.trim()); };
  let m: RegExpExecArray | null;

  if (JS_EXT.includes(ext) || ext === '.html' || ext === '.htm') {
    let src = text;
    if (ext === '.html' || ext === '.htm') {
      const reSrc = /<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi;
      while ((m = reSrc.exec(text))) add(m[1]);
      const reLink = /<link\b[^>]*\bhref\s*=\s*["']([^"']+\.(?:css|scss|less))["']/gi;
      while ((m = reLink.exec(text))) add(m[1]);
      // Solo el JS de los <script> inline
      src = [...text.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map(x => x[1]).join('\n');
    } else if (ext === '.vue' || ext === '.svelte') {
      src = [...text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(x => x[1]).join('\n');
      const reStyle = /@(?:import|use)\s+['"]([^'"]+)['"]/g;
      while ((m = reStyle.exec(text))) add(m[1]);
    }
    src = stripJsComments(src);
    const reFrom = /\b(?:import|export)\s+(?:type\s+)?(?:[\w$*{}\s,]+?\s+from\s+)?['"]([^'"\n]+)['"]/g;
    while ((m = reFrom.exec(src))) add(m[1]);
    const reCall = /\b(?:require|import)\s*\(\s*['"]([^'"\n]+)['"]\s*\)/g;
    while ((m = reCall.exec(src))) add(m[1]);
    const reRef = /\/\/\/\s*<reference\s+path=["']([^"']+)["']/g;
    while ((m = reRef.exec(text))) add(m[1]);
  } else if (STYLE_EXT.includes(ext)) {
    const re = /@(?:import|use|forward)\s+(?:url\(\s*)?['"]([^'"]+)['"]/g;
    while ((m = re.exec(text))) add(m[1]);
  } else if (ext === '.py') {
    const reFrom = /^[ \t]*from[ \t]+(\.*[\w.]*)[ \t]+import[ \t]+([^\n#]+)/gm;
    while ((m = reFrom.exec(text))) {
      add('py:' + m[1]);
      // "from . import a, b" → también cuentan los submódulos a y b
      if (/^\.+$/.test(m[1])) m[2].replace(/[()\\]/g, '').split(',').forEach(n => { const w = n.trim().split(/\s+/)[0]; if (/^\w+$/.test(w)) add('py:' + m![1] + w); });
    }
    const reImp = /^[ \t]*import[ \t]+([\w.]+(?:[ \t]*,[ \t]*[\w.]+)*)/gm;
    while ((m = reImp.exec(text))) m[1].split(',').forEach(n => add('py:' + n.trim()));
  }
  return [...out];
}

/** Primera frase de un comentario o docstring al inicio del archivo (descripción del autor). */
export function leadingComment(text: string, path: string): string | undefined {
  const ext = extOf(path);
  let src = text.replace(/^﻿/, '').replace(/^#!.*\n/, '');
  let raw: string | undefined;
  if (ext === '.py') {
    src = src.replace(/^(\s*#.*\n)*/, m => { raw = raw ?? m.replace(/^\s*#\s?/gm, ' '); return ''; });
    const doc = /^\s*[rRuU]?("""|''')([\s\S]*?)\1/.exec(src);
    if (doc) raw = doc[2];
  } else if (JS_EXT.includes(ext) || STYLE_EXT.includes(ext)) {
    const block = /^\s*\/\*\*?([\s\S]*?)\*\//.exec(src);
    if (block) raw = block[1].replace(/^\s*\*\s?/gm, ' ');
    else {
      const lines = /^(\s*\/\/.*\n?)+/.exec(src);
      if (lines) raw = lines[0].replace(/^\s*\/\/\s?/gm, ' ');
    }
  }
  if (!raw) return undefined;
  const clean = raw.replace(/@\w+.*$/gm, '').replace(/\s+/g, ' ').trim();
  if (!clean || clean.length < 12 || /copyright|license|eslint-disable|@ts-|prettier-ignore/i.test(clean)) return undefined;
  const sentence = /^(.{12,220}?[.!?])(\s|$)/.exec(clean);
  const s = sentence ? sentence[1] : clean;
  return s.length > 220 ? s.slice(0, 217) + '…' : s;
}

/* ---------------- resolución ---------------- */

export interface AliasConfig {
  baseUrl?: string;                    // relativo a la raíz
  paths: Array<[string, string[]]>;    // patrón ("@/*") → destinos ("src/*") ya relativos a la raíz
}

export function parseJsonc(text: string): any {
  let out = '', i = 0, inStr = false;
  while (i < text.length) {
    const c = text[i], n = text[i + 1];
    if (inStr) { out += c; if (c === '\\') { out += n ?? ''; i += 2; continue; } if (c === '"') inStr = false; i++; continue; }
    if (c === '"') { inStr = true; out += c; i++; continue; }
    if (c === '/' && n === '/') { while (i < text.length && text[i] !== '\n') i++; continue; }
    if (c === '/' && n === '*') { i += 2; while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++; i += 2; continue; }
    out += c; i++;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1'));
}

export function aliasFromTsconfig(json: any, configDir = ''): AliasConfig {
  const co = json?.compilerOptions ?? {};
  const baseUrl = co.baseUrl != null ? (joinPath(configDir, co.baseUrl) ?? '') : undefined;
  const base = baseUrl ?? configDir;
  const paths: Array<[string, string[]]> = [];
  for (const [k, v] of Object.entries<any>(co.paths ?? {})) {
    if (Array.isArray(v)) paths.push([k, v.map((t: string) => joinPath(base, t) ?? t)]);
  }
  return { baseUrl, paths };
}

export class Resolver {
  constructor(private files: Set<string>, private alias: AliasConfig) {}

  private tryFile(p: string | null): string | undefined {
    if (p == null) return undefined;
    if (this.files.has(p)) return p;
    for (const e of RESOLVE_EXT) if (this.files.has(p + e)) return p + e;
    for (const e of RESOLVE_EXT) if (this.files.has(p + '/index' + e)) return p + '/index' + e;
    // Estilo ESM de TypeScript: "./foo.js" apunta a "./foo.ts"
    const m = /\.(m|c)?jsx?$/.exec(p);
    if (m) {
      const stem = p.slice(0, -m[0].length);
      for (const e of ['.ts', '.tsx', '.mts', '.cts']) if (this.files.has(stem + e)) return stem + e;
    }
    // SCSS parciales: "@use 'vars'" → "_vars.scss"
    const d = dirname(p), b = basename(p);
    for (const e of ['.scss', '.sass']) if (this.files.has((d ? d + '/' : '') + '_' + b + e)) return (d ? d + '/' : '') + '_' + b + e;
    return undefined;
  }

  resolve(spec: string, from: string): string | undefined {
    if (spec.startsWith('py:')) return this.resolvePy(spec.slice(3), from);
    const clean = spec.split(/[?#]/)[0];
    if (!clean || /^[a-z][a-z0-9+.-]*:\/\//i.test(clean) || clean.startsWith('data:')) return undefined;
    const fromDir = dirname(from);
    if (clean.startsWith('.')) return this.tryFile(joinPath(fromDir, clean));
    if (clean.startsWith('/')) return this.tryFile(joinPath('', clean)) ?? this.tryFile(joinPath('public', clean));
    if (clean.startsWith('~')) { const r = this.tryFile(joinPath('', clean.slice(1).replace(/^\//, ''))); if (r) return r; }

    for (const [pattern, targets] of this.alias.paths) {
      const star = pattern.indexOf('*');
      let rest: string | null = null;
      if (star < 0) { if (clean === pattern) rest = ''; }
      else {
        const pre = pattern.slice(0, star), post = pattern.slice(star + 1);
        if (clean.startsWith(pre) && clean.endsWith(post) && clean.length >= pre.length + post.length) rest = clean.slice(pre.length, clean.length - post.length);
      }
      if (rest == null) continue;
      for (const t of targets) { const r = this.tryFile(t.replace('*', rest)); if (r) return r; }
    }
    if (this.alias.baseUrl != null) { const r = this.tryFile(joinPath(this.alias.baseUrl, clean)); if (r) return r; }
    // Alias muy comunes cuando no hay tsconfig: "@/x" y "~/x" → "src/x"
    if (!this.alias.paths.length && /^[@~]\//.test(clean)) return this.tryFile(joinPath('src', clean.slice(2)));
    return undefined; // paquete externo (npm)
  }

  private resolvePy(mod: string, from: string): string | undefined {
    const dots = /^\.*/.exec(mod)![0].length;
    const parts = mod.slice(dots).split('.').filter(Boolean);
    const tryMod = (base: string | null) => {
      if (base == null) return undefined;
      const p = parts.length ? joinPath(base, parts.join('/')) : base;
      if (p == null) return undefined;
      if (this.files.has(p + '.py')) return p + '.py';
      if (this.files.has(p + '/__init__.py')) return p + '/__init__.py';
      return undefined;
    };
    if (dots) {
      let base: string | null = dirname(from);
      for (let i = 1; i < dots && base != null; i++) base = base ? dirname(base) : null;
      return tryMod(base);
    }
    return tryMod('') ?? tryMod('src') ?? tryMod(dirname(from));
  }
}

/* ---------------- globs (files.exclude) ---------------- */

/** Convierte un glob de VS Code ("**\/.git", "**\/*.{log,tmp}") en una expresión regular sobre rutas relativas. */
export function globToRegex(glob: string): RegExp {
  let re = '', i = 0, inGroup = 0;
  const g = glob.replace(/^\.\//, '').replace(/\/+$/, '');
  while (i < g.length) {
    const c = g[i];
    if (c === '*') {
      if (g[i + 1] === '*') {
        const atSegStart = i === 0 || g[i - 1] === '/';
        if (g[i + 2] === '/' && atSegStart) { re += '(?:.*/)?'; i += 3; continue; }
        re += '.*'; i += 2; continue;
      }
      re += '[^/]*'; i++; continue;
    }
    if (c === '?') { re += '[^/]'; i++; continue; }
    if (c === '{') { re += '(?:'; inGroup++; i++; continue; }
    if (c === '}' && inGroup) { re += ')'; inGroup--; i++; continue; }
    if (c === ',' && inGroup) { re += '|'; i++; continue; }
    if (c === '[') {
      const end = g.indexOf(']', i + 1);
      if (end > i) { re += '[' + g.slice(i + 1, end).replace(/^!/, '^').replace(/\\/g, '\\\\') + ']'; i = end + 1; continue; }
    }
    re += c.replace(/[.+^$()|\\\]]/g, '\\$&'); i++;
  }
  return new RegExp('^' + re + '$', 'i');
}

/* ---------------- puntos de entrada ---------------- */

const ENTRY_NAMES = /^(main|index|app|extension|server|cli|manage|wsgi|asgi|__main__)\.(tsx?|jsx?|mjs|cjs|py|vue|svelte)$/i;

export function findEntries(files: string[], importedBy: Map<string, string[]>, imports: Map<string, string[]>, pkg?: any): string[] {
  const set = new Set(files);
  const entries = new Set<string>();
  const addMapped = (p: unknown) => {
    if (typeof p !== 'string') return;
    const n = joinPath('', p);
    if (!n) return;
    if (set.has(n)) { entries.add(n); return; }
    // "out/extension.js" o "dist/index.js" → buscar la fuente en src/
    const stem = n.replace(/^(out|dist|build|lib)\//, 'src/').replace(/\.(m|c)?js$/, '');
    for (const e of ['.ts', '.tsx', '.js', '.mjs', '.jsx']) if (set.has(stem + e)) { entries.add(stem + e); return; }
  };
  if (pkg) {
    addMapped(pkg.main); addMapped(pkg.module); addMapped(pkg.browser);
    if (typeof pkg.bin === 'string') addMapped(pkg.bin);
    else if (pkg.bin) Object.values(pkg.bin).forEach(addMapped);
  }
  for (const f of files) {
    const depth = f.split('/').length - 1;
    const name = basename(f);
    if (/^index\.html?$/i.test(name) && depth <= 1 && (imports.get(f)?.length ?? 0) > 0) entries.add(f);
    else if (ENTRY_NAMES.test(name) && depth <= 2 && roleOf(f) === 'code' && !(importedBy.get(f)?.length) && (imports.get(f)?.length ?? 0) > 0) entries.add(f);
  }
  return [...entries];
}

/** BFS desde los puntos de entrada: para cada archivo alcanzable, el archivo anterior en la ruta más corta. */
export function shortestParents(entries: string[], imports: Map<string, string[]>): Record<string, string | null> {
  const prev: Record<string, string | null> = {};
  const q: string[] = [];
  for (const e of entries) { prev[e] = null; q.push(e); }
  for (let i = 0; i < q.length; i++) {
    for (const t of imports.get(q[i]) ?? []) if (!(t in prev)) { prev[t] = q[i]; q.push(t); }
  }
  return prev;
}
