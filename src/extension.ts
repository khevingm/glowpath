import * as vscode from 'vscode';
import { ProjectScanner } from './scanner';
import { loadIconTheme } from './iconTheme';
import { FileOps } from './fileOps';
import { Decorations } from './decorations';

const t = (message: string, ...args: Array<string | number | boolean>) => vscode.l10n.t(message, ...args);

export function activate(context: vscode.ExtensionContext) {
  const provider = new NeonExplorerProvider(context);
  context.subscriptions.push(
    // La vista se mantiene viva al ocultarla: al volver aparece al instante, sin recargar el mapa.
    vscode.window.registerWebviewViewProvider(NeonExplorerProvider.viewId, provider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.commands.registerCommand('glowpath.refresh', () => provider.rescan()),
    vscode.commands.registerCommand('glowpath.replay', () => provider.post({ type: 'replay' })),
    vscode.commands.registerCommand('glowpath.collapseAll', () => provider.post({ type: 'collapseAll' })),
    vscode.commands.registerCommand('glowpath.newFile', () => provider.post({ type: 'createAtFocus', kind: 'file' })),
    vscode.commands.registerCommand('glowpath.newFolder', () => provider.post({ type: 'createAtFocus', kind: 'folder' })),
    ...registerContextCommands(provider.ops, () => provider.selection),
    provider,
  );
}

export function deactivate() {}

/** Comandos del menú contextual. VS Code les pasa el contexto de la fila (data-vscode-context). */
function registerContextCommands(ops: FileOps, selection: () => string[]): vscode.Disposable[] {
  const at = (ctx: any): string => (ctx && typeof ctx.path === 'string' ? ctx.path : '');
  const cmd = (name: string, fn: (rel: string) => unknown) =>
    vscode.commands.registerCommand(`glowpath.ctx.${name}`, (ctx: any) => fn(at(ctx)));
  /** Si la fila del clic derecho es parte de la selección múltiple, se actúa sobre toda la selección. */
  const targets = (rel: string): string[] => {
    const sel = selection();
    if (sel.length < 2 || !sel.includes(rel)) return [rel];
    return sel.filter(p => !sel.some(q => q !== p && p.startsWith(q + '/'))); // sin hijos de carpetas incluidas
  };
  return [
    cmd('newFile', rel => ops.beginCreate(rel, 'file')),
    cmd('newFolder', rel => ops.beginCreate(rel, 'folder')),
    cmd('importFiles', rel => ops.importFromDialog(rel)),
    cmd('openWith', rel => ops.openWith(rel)),
    cmd('openToSide', rel => Promise.all(targets(rel).map(r => ops.openToSide(r)))),
    cmd('revealInOS', rel => ops.revealInOS(rel)),
    cmd('revealInExplorer', rel => ops.revealInNativeExplorer(rel)),
    cmd('openInTerminal', rel => ops.openInTerminal(rel)),
    cmd('findInFolder', rel => ops.findInFolder(rel)),
    cmd('selectForCompare', rel => ops.selectForCompare(rel)),
    cmd('compareWithSelected', rel => ops.compareWithSelected(rel)),
    cmd('cut', rel => ops.copy(targets(rel), true)),
    cmd('copy', rel => ops.copy(targets(rel), false)),
    cmd('compareSelected', () => { const s = selection(); if (s.length === 2) return ops.compareTwo(s[0], s[1]); }),
    cmd('paste', rel => ops.paste(rel)),
    cmd('copyPath', rel => ops.copyPath(targets(rel), false)),
    cmd('copyRelativePath', rel => ops.copyPath(targets(rel), true)),
    cmd('rename', rel => ops.beginRename(rel)),
    cmd('delete', rel => ops.delete(targets(rel))),
  ];
}

/**
 * Comando del propio VS Code que abre editores desde la interfaz, sin pasar por el proceso
 * de extensiones. La vista lo invoca con un enlace "command:" para abrir archivos a la
 * velocidad del explorador nativo. Es interno: si no funciona, se vuelve a vscode.open.
 */
const FAST_OPEN_COMMAND = '_workbench.open';
/** Abre "Extensiones en ejecución", donde se ve cuánto tiempo consume cada extensión. */
const RUNNING_EXTENSIONS_COMMAND = 'workbench.action.showRuntimeExtensions';
const NEON_COLORS = ['fucsia', 'verde', 'azul', 'violeta', 'magenta', 'cian', 'rosa', 'menta', 'lima'];

class NeonExplorerProvider implements vscode.WebviewViewProvider, vscode.Disposable {
  static readonly viewId = 'glowpath.tree';

  private view?: vscode.WebviewView;
  private viewReady = false;
  private scanner?: ProjectScanner;
  private scanning?: Promise<void>;
  private graph?: unknown;               // último grafo enviado (o leído de la caché)
  private cts?: vscode.CancellationTokenSource;
  private disposables: vscode.Disposable[] = [];
  private pending = { changed: new Set<string>(), created: new Set<string>(), deleted: new Set<string>() };
  private flushTimer?: NodeJS.Timeout;
  private syncTimer?: NodeJS.Timeout;
  private lastActive?: string;
  /** Selección múltiple de la vista (vacía si solo hay un elemento seleccionado). */
  selection: string[] = [];
  private userPickUntil = 0;             // tras un clic en la vista, se ignoran los eventos intermedios del editor
  private log = vscode.window.createOutputChannel('Glowpath', { log: true });
  // Colores de Git y errores, como en el explorador nativo.
  private decorations = new Decorations({
    rel: uri => this.scanner?.rel(uri),
    folder: () => vscode.workspace.workspaceFolders?.[0],
    paths: () => this.scanner?.listPaths() ?? { dirs: [], files: [] },
    post: msg => { if (this.viewReady) this.post(msg); },
    log: this.log,
  });
  readonly ops = new FileOps({
    folder: () => vscode.workspace.workspaceFolders?.[0],
    post: msg => this.post(msg),
    log: this.log,
    // Cambios hechos por la propia extensión: se aplican enseguida, sin esperar al watcher.
    changed: (created, deleted) => {
      for (const p of created) this.pending.created.add(p);
      for (const p of deleted) this.pending.deleted.add(p);
      clearTimeout(this.flushTimer);
      this.flushTimer = setTimeout(() => this.flush(), 30);
    },
  });
  private iconRoot?: vscode.Uri;
  private healthTimer?: NodeJS.Timeout;
  private slow = false;
  private healthDismissed = false;   // el usuario lo ocultó: no se vuelve a mostrar en esta sesión
  private busyUntil = 0;             // mientras esta extensión carga el proyecto, no se mide

  constructor(private readonly context: vscode.ExtensionContext) {
    const watcher = vscode.workspace.createFileSystemWatcher('**/*');
    this.disposables.push(
      watcher,
      watcher.onDidChange(u => this.queue('changed', u)),
      watcher.onDidCreate(u => this.queue('created', u)),
      watcher.onDidDelete(u => this.queue('deleted', u)),
      vscode.window.onDidChangeActiveTextEditor(() => { this.confirmFastOpen(); this.scheduleSync(); }),
      vscode.window.tabGroups.onDidChangeTabs(() => { this.confirmFastOpen(); this.scheduleSync(); }),
      vscode.workspace.onDidChangeWorkspaceFolders(() => this.rescan()),
      vscode.extensions.onDidChange(() => void this.sendIconTheme()),
      vscode.workspace.onDidChangeConfiguration(e => {
        if (e.affectsConfiguration('workbench.iconTheme')) void this.sendIconTheme();
        if (e.affectsConfiguration('glowpath.fastOpen')) this.fastOpenBroken = false;
        if (e.affectsConfiguration('glowpath.lazyFolders') || e.affectsConfiguration('glowpath.maxFiles') || e.affectsConfiguration('files.exclude')) this.rescan();
        else if (e.affectsConfiguration('glowpath')) this.post({ type: 'settings', settings: this.settings() });
      }),
    );
    // Empieza a analizar en segundo plano al arrancar, aunque la vista aún no esté abierta.
    this.graph = this.cacheKey() ? this.context.workspaceState.get(this.cacheKey()!) : undefined;
    setTimeout(() => this.startScan(), 0);
    this.startHealthMonitor();
    // Estado inicial de la selección: sin esto, las opciones "solo con un elemento" del menú quedaban ocultas.
    void vscode.commands.executeCommand('setContext', 'glowpath.multiSelect', false);
    void vscode.commands.executeCommand('setContext', 'glowpath.multiCount', 0);
  }

  /**
   * Mide si el proceso de extensiones (compartido por todas) va saturado: cada 250 ms se
   * comprueba cuánto se retrasa un temporizador. Si el retraso se mantiene alto, se avisa
   * en la vista con un enlace a "Extensiones en ejecución" para que el usuario vea cuál es.
   */
  private startHealthMonitor() {
    const STEP = 250;
    let expected = Date.now() + STEP, windowStart = Date.now(), sum = 0, n = 0, max = 0, slowWindows = 0, okWindows = 0;
    const tick = () => {
      const now = Date.now();
      const lag = Math.max(0, now - expected);
      sum += lag; n++; max = Math.max(max, lag);
      if (now - windowStart >= 5000) {
        const avg = sum / n;
        // No se cuenta mientras esta propia extensión carga el proyecto (no culparse a sí misma).
        const bad = now > this.busyUntil && (max >= 2000 || avg >= 500);
        if (bad) { slowWindows++; okWindows = 0; } else { okWindows++; slowWindows = 0; }
        if (!this.slow && slowWindows >= 3) {
          this.slow = true;
          this.log.warn(`The VS Code extension host is slow (average delay ${Math.round(avg)} ms, max ${max} ms). Another extension is keeping it busy: check "Developer: Show Running Extensions".`);
          if (!this.healthDismissed) this.post({ type: 'health', slow: true, lag: Math.round(avg) });
        } else if (this.slow && okWindows >= 3) {
          this.slow = false;
          this.post({ type: 'health', slow: false });
        }
        windowStart = now; sum = 0; n = 0; max = 0;
      }
      expected = Date.now() + STEP;
      this.healthTimer = setTimeout(tick, STEP);
    };
    this.healthTimer = setTimeout(tick, STEP);
  }

  /** Envía a la vista el tema de iconos activo de VS Code. */
  private async sendIconTheme() {
    if (!this.view) return;
    try {
      const { data, root } = await loadIconTheme(this.view.webview);
      if (root?.toString() !== this.iconRoot?.toString()) {
        this.iconRoot = root;
        this.view.webview.options = this.webviewOptions();
      }
      this.post({ type: 'iconTheme', data: data ?? null });
    } catch (err) {
      this.log.warn(`Could not load the file icon theme: ${err}`);
      this.post({ type: 'iconTheme', data: null });
    }
  }

  private webviewOptions(): vscode.WebviewOptions {
    const media = vscode.Uri.joinPath(this.context.extensionUri, 'media');
    return {
      enableScripts: true,
      localResourceRoots: this.iconRoot ? [media, this.iconRoot] : [media],
      // Solo estos dos comandos: abrir editores (apertura directa) y ver extensiones en ejecución.
      enableCommandUris: [FAST_OPEN_COMMAND, RUNNING_EXTENSIONS_COMMAND],
    };
  }

  dispose() {
    this.cts?.cancel();
    this.scanner?.dispose();
    this.decorations.dispose();
    clearTimeout(this.healthTimer);
    clearTimeout(this.syncTimer);
    clearTimeout(this.flushTimer);
    this.log.dispose();
    this.disposables.forEach(d => d.dispose());
  }

  resolveWebviewView(view: vscode.WebviewView) {
    this.view = view;
    const media = vscode.Uri.joinPath(this.context.extensionUri, 'media');
    view.webview.options = this.webviewOptions();
    view.webview.html = this.html(view.webview, media);
    view.webview.onDidReceiveMessage(msg => this.onMessage(msg), undefined, this.disposables);
    view.onDidChangeVisibility(() => { if (view.visible) this.syncActive(true); }, undefined, this.disposables);
    view.onDidDispose(() => { this.view = undefined; this.viewReady = false; }, undefined, this.disposables);
  }

  post(msg: unknown) {
    this.view?.webview.postMessage(msg);
  }

  rescan() {
    this.startScan();
  }

  private cacheKey(): string | undefined {
    const folder = vscode.workspace.workspaceFolders?.[0];
    return folder && `glowpath.graph:${folder.uri.toString()}`;
  }

  /** Fase 1: lista de archivos → árbol visible. Fase 2: imports → arcos y rutas. */
  private startScan() {
    const folder = vscode.workspace.workspaceFolders?.[0];
    this.cts?.cancel();
    if (!folder) { this.scanner = undefined; this.graph = undefined; this.post({ type: 'empty' }); return; }
    const cts = this.cts = new vscode.CancellationTokenSource();
    this.scanner?.dispose(); // termina el hilo del análisis anterior
    if (this.scanner && this.scanner.folder.uri.toString() !== folder.uri.toString()) {
      this.graph = this.context.workspaceState.get(this.cacheKey()!);
      if (this.graph && this.viewReady) this.post({ type: 'graph', data: this.graph });
    }
    const scanner = this.scanner = new ProjectScanner(folder);
    if (!this.graph) this.post({ type: 'loading', rootName: folder.name });
    this.busyUntil = Date.now() + 60000;
    this.scanning = (async () => {
      const t0 = Date.now();
      await scanner.listFiles(cts.token);
      if (cts.token.isCancellationRequested) return;
      this.log.info(`Tree of ${folder.name}: ${scanner.fileCount} files listed in ${Date.now() - t0} ms`);
      // Si ya hay un mapa en caché, se conserva hasta tener los imports nuevos (evita que los arcos parpadeen).
      if (!this.graph) this.publish(await scanner.build());
      const t1 = Date.now();
      await scanner.parseAll(cts.token);
      if (cts.token.isCancellationRequested) return;
      const g = await scanner.build();
      this.log.info(`Imports analyzed in ${Date.now() - t1} ms on ${scanner.analyzerMode} (total ${Date.now() - t0} ms)`);
      this.publish(g);
      const key = this.cacheKey();
      if (key && scanner.fileCount <= 20000) void this.context.workspaceState.update(key, g);
      this.busyUntil = Date.now() + 5000;
    })().catch(err => { if (!cts.token.isCancellationRequested) this.log.error(`Error while analyzing the project: ${err}`); });
  }

  private publish(graph: unknown) {
    this.graph = graph;
    this.decorations.refreshIgnored(); // la lista de archivos pudo cambiar
    if (!this.viewReady) return;
    this.post({ type: 'graph', data: graph });
    this.syncActive(true);
    this.decorations.schedule(0);
  }

  private settings() {
    const cfg = vscode.workspace.getConfiguration('glowpath');
    const folder = vscode.workspace.workspaceFolders?.[0];
    return {
      animations: cfg.get<boolean>('animations', true),
      // Sin elegir: '' → el webview usa menta en temas oscuros y azul eléctrico en claros.
      neonColor: (() => {
        const i = cfg.inspect<string>('neonColor');
        return i?.workspaceFolderValue ?? i?.workspaceValue ?? i?.globalValue ?? '';
      })(),
      focusMode: cfg.get<boolean>('focusMode', false),
      fastOpen: cfg.get<boolean>('fastOpen', true) && !this.fastOpenBroken,
      rootUri: folder && { scheme: folder.uri.scheme, authority: folder.uri.authority, path: folder.uri.path.replace(/\/$/, '') },
    };
  }

  /* ---------- apertura directa (sin pasar por el proceso de extensiones) ---------- */
  private fastOpenBroken = false;
  private pendingFast?: { path: string; t: number; pin: boolean };

  /** La vista avisa de que abrió un archivo directamente; se comprueba que de verdad se abrió. */
  private onFastOpen(path: string, t: number, pin: boolean) {
    this.lastActive = path;
    this.userPickUntil = Date.now() + 700;
    const active = this.activeUri();
    if (active && this.scanner?.rel(active) === path) return; // ya era el archivo activo
    const req = this.pendingFast = { path, t, pin };
    // Dos comprobaciones separadas, para dar tiempo a procesar el evento del editor si este proceso iba cargado.
    setTimeout(() => setTimeout(() => {
      if (this.pendingFast !== req) return;
      this.pendingFast = undefined;
      this.fastOpenBroken = true;
      this.log.warn(`Direct open did not work for ${path}: falling back to vscode.open for this session.`);
      this.post({ type: 'settings', settings: this.settings() });
      if (this.scanner) void vscode.commands.executeCommand('vscode.open', this.scanner.uriOf(path), { preview: !pin, preserveFocus: !pin });
    }, 600), 2500);
  }

  /** Se llama con cada cambio de editor: confirma la apertura directa y mide cuánto tardó. */
  private confirmFastOpen() {
    if (!this.pendingFast || !this.scanner) return;
    const uri = this.activeUri();
    if (uri && this.scanner.rel(uri) === this.pendingFast.path) {
      this.log.info(`${this.pendingFast.path} · direct open · editor active after ${Date.now() - this.pendingFast.t} ms (measured when the event reached the extension)`);
      this.pendingFast = undefined;
    }
  }

  private async onMessage(msg: any) {
    switch (msg?.type) {
      case 'ready':
        this.viewReady = true;
        this.post({ type: 'settings', settings: this.settings() });
        void this.sendIconTheme();
        if (this.slow && !this.healthDismissed) this.post({ type: 'health', slow: true });
        if (this.graph) this.publish(this.graph);
        else if (!this.scanner) this.startScan();
        else this.post({ type: 'loading', rootName: this.scanner.folder.name });
        break;
      case 'open':
        if (this.scanner && typeof msg.path === 'string') {
          const received = Date.now();
          this.lastActive = msg.path;
          this.userPickUntil = received + 700;
          try {
            await vscode.commands.executeCommand('vscode.open', this.scanner.uriOf(msg.path), {
              preview: !msg.pin,
              preserveFocus: !msg.pin,
            });
          } finally {
            const opened = Date.now();
            // La vista espera este aviso para animar, así no compite con la apertura del editor.
            this.post({ type: 'opened', path: msg.path });
            if (typeof msg.t === 'number') {
              this.log.info(`${msg.path} · click→extension ${received - msg.t} ms · open editor ${opened - received} ms · total ${opened - msg.t} ms`);
            }
          }
        }
        break;
      // Operaciones de archivo desde la vista (teclado, arrastrar y soltar, nombre escrito en la fila)
      case 'commitEdit': await this.ops.commitEdit(msg); break;
      // Archivos arrastrados desde el sistema operativo
      case 'importStart': await this.ops.importStart(msg); break;
      case 'importDirs': this.ops.importDirs(msg); break;
      case 'importFile': this.ops.importFile(msg); break;
      case 'importDone': await this.ops.importDone(msg); break;
      case 'selection':
        this.selection = Array.isArray(msg.paths) ? msg.paths.filter((p: unknown) => typeof p === 'string') : [];
        void vscode.commands.executeCommand('setContext', 'glowpath.multiCount', this.selection.length);
        void vscode.commands.executeCommand('setContext', 'glowpath.multiSelect', this.selection.length > 1);
        break;
      case 'move': if (Array.isArray(msg.sources) && typeof msg.target === 'string') await this.ops.move(msg.sources, msg.target); break;
      case 'delete': if (Array.isArray(msg.paths)) await this.ops.delete(msg.paths); break;
      case 'copy': if (Array.isArray(msg.paths)) this.ops.copy(msg.paths, !!msg.cut); break;
      case 'paste': if (typeof msg.path === 'string') await this.ops.paste(msg.path); break;
      case 'beginRename': if (typeof msg.path === 'string') this.ops.beginRename(msg.path); break;
      case 'setNeon':
        // Selector de color de la vista: se guarda en los ajustes del usuario.
        if (NEON_COLORS.includes(msg.value)) {
          await vscode.workspace.getConfiguration('glowpath').update('neonColor', msg.value, vscode.ConfigurationTarget.Global);
        }
        break;
      case 'healthDismissed':
        this.healthDismissed = true;
        break;
      case 'fastOpen':
        if (typeof msg.path === 'string') this.onFastOpen(msg.path, typeof msg.t === 'number' ? msg.t : Date.now(), !!msg.pin);
        break;
      case 'expand':
        // Carpeta que se carga al abrirla (node_modules, dist…, o pendiente por el límite)
        if (this.scanner && typeof msg.path === 'string') {
          await this.scanning;
          if (await this.scanner.loadDir(msg.path)) {
            const g = await this.scanner.build();
            this.graph = g;
            if (this.viewReady) this.post({ type: 'graph', data: g });
          }
        }
        break;
      case 'revealInOS':
        if (this.scanner && typeof msg.path === 'string') {
          await vscode.commands.executeCommand('revealFileInOS', this.scanner.uriOf(msg.path));
        }
        break;
    }
  }


  private activeUri(): vscode.Uri | undefined {
    const editor = vscode.window.activeTextEditor;
    if (editor) return editor.document.uri;
    const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input as any;
    return input?.uri instanceof vscode.Uri ? input.uri : input?.modified instanceof vscode.Uri ? input.modified : undefined;
  }

  /** Abrir un archivo dispara varios eventos seguidos; se agrupan para enviar solo el estado final. */
  private scheduleSync() {
    clearTimeout(this.syncTimer);
    this.syncTimer = setTimeout(() => this.syncActive(), 60);
  }

  private syncActive(force = false) {
    if (!this.scanner || !this.view || !this.viewReady) return;
    if (!vscode.workspace.getConfiguration('glowpath').get<boolean>('followActiveEditor', true)) return;
    const uri = this.activeUri();
    const rel = uri && this.scanner.rel(uri);
    if (!rel || (!force && rel === this.lastActive)) return;
    // Justo después de un clic en la vista, ignora estados intermedios con el archivo anterior.
    if (!force && Date.now() < this.userPickUntil) return;
    this.lastActive = rel;
    this.post({ type: 'select', path: rel });
  }

  private queue(kind: 'changed' | 'created' | 'deleted', uri: vscode.Uri) {
    const rel = this.scanner?.rel(uri);
    if (!rel || this.scanner!.ignoresEvent(rel)) return;
    this.pending[kind].add(rel);
    clearTimeout(this.flushTimer);
    this.flushTimer = setTimeout(() => this.flush(), 400);
  }

  private async flush() {
    if (!this.scanner) return;
    await this.scanning;
    const { changed, created, deleted } = this.pending;
    this.pending = { changed: new Set(), created: new Set(), deleted: new Set() };
    const t0 = Date.now();
    if (await this.scanner.applyChanges(changed, created, deleted)) {
      const g = await this.scanner.build();
      this.decorations.refreshIgnored();
      const sample = [...created, ...deleted, ...changed].slice(0, 3).join(', ');
      this.log.info(`Disk changes (${created.size} created, ${deleted.size} deleted, ${changed.size} edited: ${sample}) → map updated in ${Date.now() - t0} ms`);
      this.graph = g;
      if (this.viewReady) this.post({ type: 'graph', data: g });
    }
  }

  private html(webview: vscode.Webview, media: vscode.Uri): string {
    const nonce = [...Array(32)].map(() => Math.floor(Math.random() * 36).toString(36)).join('');
    const css = webview.asWebviewUri(vscode.Uri.joinPath(media, 'main.css'));
    const js = webview.asWebviewUri(vscode.Uri.joinPath(media, 'main.js'));
    return `<!doctype html>
<html lang="${vscode.env.language}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; img-src ${webview.cspSource} data:; font-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${css}">
<title>Glowpath</title>
</head>
<body data-neon="menta">
  <div class="scroll" id="scroll" data-vscode-context='{"webviewSection":"root","path":"","preventDefaultContextMenuItems":true}'>
    <div class="tree" id="tree" data-vscode-context='{"webviewSection":"root","path":"","preventDefaultContextMenuItems":true}'>
      <svg id="pipes" aria-hidden="true"></svg>
      <div id="glass" class="glass" aria-hidden="true"></div>
      <div id="rows" role="tree" aria-label="${t('Project files')}"></div>
    </div>
    <p class="msg" id="msg">${t('Analyzing the project…')}</p>
  </div>
  <div class="health" id="health" role="status" hidden>
    <p title="${t('Another extension is keeping the VS Code extension host busy.')}">${t('VS Code is slow because of another extension')}</p>
    <div class="health-actions">
      <a href="command:${RUNNING_EXTENSIONS_COMMAND}" title="${t('Opens Running Extensions: shows how much time each one takes')}">${t('See which')}</a>
      <button type="button" id="healthClose" title="${t('Hide for this session')}" aria-label="${t('Hide warning for this session')}">×</button>
    </div>
  </div>
  <div class="sash" id="sash" role="separator" aria-orientation="horizontal" aria-label="${t('Detail panel height (drag or use the arrow keys; double-click to reset)')}" tabindex="0"></div>
  <section class="detail" id="detail" aria-live="polite" data-vscode-context='{"webviewSection":"detail"}'></section>
  <script nonce="${nonce}" src="${js}"></script>
</body>
</html>`;
  }
}
