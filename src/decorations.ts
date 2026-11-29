/**
 * Decoraciones como las del explorador nativo: estado de Git (modificado, nuevo, sin seguimiento,
 * conflicto, ignorado…) y errores/advertencias de los diagnósticos (panel Problemas).
 *
 * Git se lee de la API de la extensión de Git integrada en VS Code (la misma que usa el explorador),
 * así el estado siempre coincide. Se envía a la vista solo lo que tiene decoración.
 */
import * as vscode from 'vscode';

/** Letra que muestra el explorador nativo para cada estado de Git. I = ignorado (sin letra). */
type GitLetter = 'M' | 'A' | 'U' | 'D' | 'R' | 'C' | 'I';

export interface FileDeco { g?: GitLetter; s?: 1; e?: number; w?: number }

export interface DecorationsHost {
  rel(uri: vscode.Uri): string | undefined;
  folder(): vscode.WorkspaceFolder | undefined;
  /** Rutas actuales del árbol: carpetas y archivos (para saber cuáles ignora Git). */
  paths(): { dirs: string[]; files: string[] };
  post(msg: unknown): void;
  log: vscode.LogOutputChannel;
}

// Subconjunto de la API de vscode.git que se usa aquí.
interface GitChange { uri: vscode.Uri; status: number }
interface GitRepo {
  rootUri: vscode.Uri;
  state: { workingTreeChanges: GitChange[]; indexChanges: GitChange[]; mergeChanges: GitChange[]; untrackedChanges?: GitChange[]; onDidChange: vscode.Event<void> };
  checkIgnore(paths: string[]): Promise<Set<string>>;
}
interface GitApi { repositories: GitRepo[]; onDidOpenRepository: vscode.Event<GitRepo>; onDidCloseRepository: vscode.Event<GitRepo> }

/** Status de la API de Git → letra. Orden de prioridad: conflicto > borrado > modificado > añadido > sin seguimiento. */
function letterOf(status: number): { g: GitLetter; staged: boolean } | undefined {
  switch (status) {
    case 0: return { g: 'M', staged: true };   // INDEX_MODIFIED
    case 1: return { g: 'A', staged: true };   // INDEX_ADDED
    case 2: return { g: 'D', staged: true };   // INDEX_DELETED
    case 3: case 4: return { g: 'R', staged: true }; // INDEX_RENAMED / COPIED
    case 5: case 11: return { g: 'M', staged: false }; // MODIFIED / TYPE_CHANGED
    case 6: return { g: 'D', staged: false };  // DELETED
    case 7: return { g: 'U', staged: false };  // UNTRACKED
    case 8: return { g: 'I', staged: false };  // IGNORED
    case 9: return { g: 'A', staged: false };  // INTENT_TO_ADD
    case 10: return { g: 'R', staged: false }; // INTENT_TO_RENAME
    default: return status >= 12 && status <= 18 ? { g: 'C', staged: false } : undefined; // conflictos
  }
}
const RANK: Record<GitLetter, number> = { C: 6, D: 5, M: 4, R: 3, A: 2, U: 1, I: 0 };

export class Decorations implements vscode.Disposable {
  private git?: GitApi;
  private disposables: vscode.Disposable[] = [];
  private repoSubs = new Map<GitRepo, vscode.Disposable>();
  private timer?: NodeJS.Timeout;
  private ignoreTimer?: NodeJS.Timeout;
  private ignored = new Set<string>();

  constructor(private host: DecorationsHost) {
    this.disposables.push(
      vscode.languages.onDidChangeDiagnostics(() => this.schedule()),
      vscode.workspace.onDidChangeConfiguration(e => { if (e.affectsConfiguration('explorer.decorations')) this.schedule(0); }),
    );
    void this.initGit();
  }

  dispose() {
    clearTimeout(this.timer); clearTimeout(this.ignoreTimer);
    this.repoSubs.forEach(d => d.dispose());
    this.disposables.forEach(d => d.dispose());
  }

  private async initGit() {
    try {
      const ext = vscode.extensions.getExtension<{ getAPI(v: 1): GitApi }>('vscode.git');
      if (!ext) return;
      const exports = ext.isActive ? ext.exports : await ext.activate();
      this.git = exports.getAPI(1);
      for (const r of this.git.repositories) this.watchRepo(r);
      this.disposables.push(
        this.git.onDidOpenRepository(r => { this.watchRepo(r); this.refreshIgnored(); }),
        this.git.onDidCloseRepository(r => { this.repoSubs.get(r)?.dispose(); this.repoSubs.delete(r); this.schedule(); }),
      );
      this.refreshIgnored();
      this.schedule(0);
    } catch (e) {
      this.host.log.warn(`No se pudo leer el estado de Git: ${e}`);
    }
  }

  private watchRepo(r: GitRepo) {
    if (this.repoSubs.has(r)) return;
    this.repoSubs.set(r, r.state.onDidChange(() => this.schedule()));
  }

  /** Agrupa cambios seguidos (Git y diagnósticos cambian en ráfagas). */
  schedule(delay = 150) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.send(), delay);
  }

  /** Vuelve a preguntar a Git qué rutas ignora (al cambiar la lista de archivos). */
  refreshIgnored() {
    clearTimeout(this.ignoreTimer);
    this.ignoreTimer = setTimeout(() => void this.computeIgnored(), 300);
  }

  private async computeIgnored() {
    const folder = this.host.folder();
    if (!this.git || !folder) return;
    const repo = this.git.repositories.find(r => folder.uri.fsPath.toLowerCase().startsWith(r.rootUri.fsPath.toLowerCase()))
      ?? this.git.repositories.find(r => r.rootUri.fsPath.toLowerCase().startsWith(folder.uri.fsPath.toLowerCase()));
    if (!repo) { this.ignored.clear(); return; }
    const abs = (rel: string) => vscode.Uri.joinPath(folder.uri, ...rel.split('/')).fsPath;
    const { dirs, files } = this.host.paths();
    const next = new Set<string>();
    try {
      // Primero carpetas; los archivos dentro de una carpeta ignorada ya cuentan como ignorados.
      const ignoredAbs = await repo.checkIgnore(dirs.slice(0, 5000).map(abs));
      const norm = (p: string) => p.toLowerCase();
      const ig = new Set([...ignoredAbs].map(norm));
      for (const d of dirs) if (ig.has(norm(abs(d)))) next.add(d);
      const isUnder = (p: string) => { for (let i = p.lastIndexOf('/'); i > 0; i = p.lastIndexOf('/', i - 1)) if (next.has(p.slice(0, i))) return true; return false; };
      const rest = files.filter(f => !isUnder(f)).slice(0, 5000);
      const igFiles = new Set([...(await repo.checkIgnore(rest.map(abs)))].map(norm));
      for (const f of rest) if (igFiles.has(norm(abs(f)))) next.add(f);
    } catch (e) {
      this.host.log.warn(`No se pudo consultar qué archivos ignora Git: ${e}`);
      return;
    }
    this.ignored = next;
    this.schedule(0);
  }

  private send() {
    const decos: Record<string, FileDeco> = {};
    const put = (rel: string | undefined, d: FileDeco) => { if (rel) decos[rel] = { ...decos[rel], ...d }; };

    // Git
    for (const repo of this.git?.repositories ?? []) {
      const all = [...repo.state.mergeChanges, ...repo.state.indexChanges, ...repo.state.workingTreeChanges, ...(repo.state.untrackedChanges ?? [])];
      for (const ch of all) {
        const l = letterOf(ch.status);
        const rel = this.host.rel(ch.uri);
        if (!l || !rel) continue;
        const prev = decos[rel]?.g;
        if (!prev || RANK[l.g] > RANK[prev]) put(rel, { g: l.g, ...(l.staged ? { s: 1 as const } : {}) });
      }
    }
    for (const rel of this.ignored) if (!decos[rel]?.g) put(rel, { g: 'I' });

    // Problemas (errores y advertencias)
    for (const [uri, diags] of vscode.languages.getDiagnostics()) {
      const rel = this.host.rel(uri);
      if (!rel) continue;
      let e = 0, w = 0;
      for (const d of diags) {
        if (d.severity === vscode.DiagnosticSeverity.Error) e++;
        else if (d.severity === vscode.DiagnosticSeverity.Warning) w++;
      }
      if (e || w) put(rel, { ...(e ? { e } : {}), ...(w ? { w } : {}) });
    }

    const cfg = vscode.workspace.getConfiguration('explorer.decorations');
    this.host.post({ type: 'decorations', decos, colors: cfg.get<boolean>('colors', true), badges: cfg.get<boolean>('badges', true) });
  }
}
