/**
 * Operaciones de archivo del explorador, equivalentes a las del explorador nativo:
 * crear, cambiar nombre, mover, eliminar, copiar/cortar/pegar, copiar ruta, comparar…
 *
 * Mover y cambiar nombre usan WorkspaceEdit, igual que VS Code: así las extensiones de
 * lenguaje (TypeScript) ofrecen actualizar los imports, como en el explorador nativo.
 */
import * as vscode from 'vscode';

const t = (message: string, ...args: Array<string | number | boolean>) => vscode.l10n.t(message, ...args);
import * as path from 'path';

export interface FileOpsHost {
  folder(): vscode.WorkspaceFolder | undefined;
  /** Avisa de cambios hechos por la propia extensión, para refrescar el árbol sin esperar al watcher. */
  changed(created: string[], deleted: string[]): void;
  post(msg: unknown): void;
  log: vscode.LogOutputChannel;
}

const posix = path.posix;

export class FileOps {
  private clipboard?: { paths: string[]; cut: boolean };
  private compareLeft?: vscode.Uri;

  constructor(private host: FileOpsHost) {}

  /* ---------- utilidades ---------- */
  private root(): vscode.Uri {
    const f = this.host.folder();
    if (!f) throw new Error(t('No folder is open.'));
    return f.uri;
  }
  uri(rel: string): vscode.Uri {
    return rel ? vscode.Uri.joinPath(this.root(), ...rel.split('/')) : this.root();
  }
  private async isDir(rel: string): Promise<boolean> {
    try { return ((await vscode.workspace.fs.stat(this.uri(rel))).type & vscode.FileType.Directory) !== 0; } catch { return false; }
  }
  private async exists(rel: string): Promise<boolean> {
    try { await vscode.workspace.fs.stat(this.uri(rel)); return true; } catch { return false; }
  }
  /** Carpeta destino: la propia carpeta, o la carpeta del archivo. */
  async dirOf(rel: string): Promise<string> {
    if (!rel || await this.isDir(rel)) return rel;
    return posix.dirname(rel) === '.' ? '' : posix.dirname(rel);
  }
  private join(dir: string, name: string) { return dir ? `${dir}/${name}` : name; }
  private validName(name: string): string | undefined {
    const n = name.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (!n) return t('Type a name.');
    if (n.split('/').some(s => s === '.' || s === '..')) return t('The name cannot contain "." or ".." as a folder.');
    if (/[<>:"|?*\x00-\x1f]/.test(n)) return t('The name contains characters that are not allowed (< > : " | ? *).');
    return undefined;
  }
  private fail(msg: string) { void vscode.window.showErrorMessage(msg); }

  /* ---------- crear y cambiar nombre (la vista pide el nombre en la propia fila) ---------- */
  beginCreate(at: string, kind: 'file' | 'folder') {
    void this.dirOf(at).then(dir => this.host.post({ type: 'beginEdit', mode: kind === 'file' ? 'newFile' : 'newFolder', dir }));
  }
  beginRename(rel: string) {
    if (rel) this.host.post({ type: 'beginEdit', mode: 'rename', path: rel });
  }

  async commitEdit(msg: { mode: string; path?: string; dir?: string; name: string }) {
    const err = this.validName(msg.name ?? '');
    if (err) { this.fail(err); return; }
    const name = msg.name.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    try {
      if (msg.mode === 'rename' && msg.path) {
        const parent = posix.dirname(msg.path) === '.' ? '' : posix.dirname(msg.path);
        const target = this.join(parent, name);
        if (target === msg.path) return;
        // Cambiar solo mayúsculas/minúsculas en Windows: el archivo "ya existe" pero es el mismo.
        if (target.toLowerCase() !== msg.path.toLowerCase() && await this.exists(target)) { this.fail(t("'{0}' already exists in this folder.", name)); return; }
        await this.moveAll([[msg.path, target]]);
        this.host.post({ type: 'selectAfter', path: target });
      } else if (msg.mode === 'newFile' || msg.mode === 'newFolder') {
        const dir = msg.dir ?? '';
        const target = this.join(dir, name);
        if (await this.exists(target)) { this.fail(t("'{0}' already exists in this folder.", name)); return; }
        if (msg.mode === 'newFolder') {
          await vscode.workspace.fs.createDirectory(this.uri(target));
        } else {
          const parent = posix.dirname(target) === '.' ? '' : posix.dirname(target);
          if (parent) await vscode.workspace.fs.createDirectory(this.uri(parent)); // permite "carpeta/archivo.ts"
          await vscode.workspace.fs.writeFile(this.uri(target), new Uint8Array());
          await vscode.commands.executeCommand('vscode.open', this.uri(target)); // como el nativo: se abre al crearlo
        }
        this.host.changed([target], []);
        this.host.post({ type: 'selectAfter', path: target });
      }
    } catch (e) {
      this.fail(t('The operation could not be completed: {0}', String(e instanceof Error ? e.message : e)));
    }
  }

  /* ---------- mover (arrastrar y soltar) ---------- */
  async move(sources: string[], targetDir: string) {
    const pairs: Array<[string, string]> = [];
    for (const src of sources) {
      const parent = posix.dirname(src) === '.' ? '' : posix.dirname(src);
      if (parent === targetDir) continue; // ya está ahí
      if (targetDir === src || targetDir.startsWith(src + '/')) { this.fail(t("Cannot move '{0}' into itself.", posix.basename(src))); return; }
      pairs.push([src, this.join(targetDir, posix.basename(src))]);
    }
    if (!pairs.length) return;
    for (const [, to] of pairs) if (await this.exists(to)) { this.fail(t("'{0}' already exists in the destination folder.", posix.basename(to))); return; }

    const cfg = vscode.workspace.getConfiguration('explorer');
    if (cfg.get<boolean>('confirmDragAndDrop', true)) {
      const what = pairs.length === 1 ? `'${posix.basename(pairs[0][0])}'` : t('{0} items', pairs.length);
      const where = targetDir ? `'${posix.basename(targetDir)}'` : t('the project root');
      const MOVE = t('Move'), ALWAYS = t("Move and don't ask again");
      const pick = await vscode.window.showWarningMessage(t('Are you sure you want to move {0} into {1}?', what, where), { modal: true }, MOVE, ALWAYS);
      if (!pick) return;
      // Mismo ajuste que usa el explorador nativo.
      if (pick === ALWAYS) await cfg.update('confirmDragAndDrop', false, vscode.ConfigurationTarget.Global);
    }
    await this.moveAll(pairs);
    if (pairs.length === 1) this.host.post({ type: 'selectAfter', path: pairs[0][1] });
  }

  private async moveAll(pairs: Array<[string, string]>) {
    const edit = new vscode.WorkspaceEdit();
    for (const [from, to] of pairs) edit.renameFile(this.uri(from), this.uri(to), { overwrite: false });
    if (!await vscode.workspace.applyEdit(edit)) { this.fail(t('Could not move or rename.')); return; }
    this.host.changed(pairs.map(p => p[1]), pairs.map(p => p[0]));
  }

  /* ---------- eliminar ---------- */
  async delete(rels: string[]) {
    rels = rels.filter(Boolean);
    if (!rels.length) return;
    const what = rels.length === 1 ? `'${posix.basename(rels[0])}'` : t('{0} items', rels.length);
    const cfg = vscode.workspace.getConfiguration('explorer');
    if (cfg.get<boolean>('confirmDelete', true)) {
      const DEL = t('Move to Trash');
      const isFolder = rels.length === 1 && await this.isDir(rels[0]);
      const pick = await vscode.window.showWarningMessage(
        isFolder ? t('Are you sure you want to delete {0} and its contents?', what) : t('Are you sure you want to delete {0}?', what),
        { modal: true, detail: t('You can restore it from the Trash.') }, DEL);
      if (pick !== DEL) return;
    }
    const done: string[] = [];
    for (const rel of rels) {
      try {
        await vscode.workspace.fs.delete(this.uri(rel), { recursive: true, useTrash: true });
        done.push(rel);
      } catch {
        // Sin papelera disponible (p. ej. en remoto): se pide confirmación para borrar definitivamente.
        const FOREVER = t('Delete Permanently');
        const pick = await vscode.window.showWarningMessage(t("Could not move '{0}' to the Trash. Delete it permanently?", posix.basename(rel)), { modal: true, detail: t('This action cannot be undone.') }, FOREVER);
        if (pick !== FOREVER) continue;
        try { await vscode.workspace.fs.delete(this.uri(rel), { recursive: true, useTrash: false }); done.push(rel); }
        catch (e) { this.fail(t("Could not delete '{0}': {1}", posix.basename(rel), String(e instanceof Error ? e.message : e))); }
      }
    }
    this.host.changed([], done);
  }

  /* ---------- cortar / copiar / pegar ---------- */
  copy(rels: string[], cut: boolean) {
    rels = rels.filter(Boolean);
    if (!rels.length) return;
    this.clipboard = { paths: rels, cut };
    void vscode.commands.executeCommand('setContext', 'glowpath.canPaste', true);
    this.host.post({ type: 'clipboard', paths: rels, cut });
  }

  async paste(at: string) {
    if (!this.clipboard) return;
    const dir = await this.dirOf(at);
    const { paths, cut } = this.clipboard;
    if (cut) {
      await this.move(paths, dir);
      this.clipboard = undefined;
      void vscode.commands.executeCommand('setContext', 'glowpath.canPaste', false);
      this.host.post({ type: 'clipboard', paths: [], cut: false });
      return;
    }
    const created: string[] = [];
    for (const src of paths) {
      if (dir === src || dir.startsWith(src + '/')) { this.fail(t("Cannot paste '{0}' into itself.", posix.basename(src))); continue; }
      const target = await this.freeName(dir, posix.basename(src));
      try { await vscode.workspace.fs.copy(this.uri(src), this.uri(target), { overwrite: false }); created.push(target); }
      catch (e) { this.fail(t("Could not copy '{0}': {1}", posix.basename(src), String(e instanceof Error ? e.message : e))); }
    }
    this.host.changed(created, []);
    if (created.length === 1) this.host.post({ type: 'selectAfter', path: created[0] });
  }

  /** "archivo.ts" → "archivo copy.ts", "archivo copy 2.ts"… como el explorador nativo. */
  private async freeName(dir: string, base: string): Promise<string> {
    let candidate = this.join(dir, base);
    if (!await this.exists(candidate)) return candidate;
    const ext = posix.extname(base), stem = ext && ext !== base ? base.slice(0, -ext.length) : base;
    for (let i = 1; i < 1000; i++) {
      candidate = this.join(dir, `${stem} copy${i > 1 ? ' ' + i : ''}${ext !== base ? ext : ''}`);
      if (!await this.exists(candidate)) return candidate;
    }
    return candidate;
  }

  /* ---------- rutas, sistema y búsqueda ---------- */
  /** Copia una o varias rutas (una por línea, como el explorador nativo). */
  async copyPath(rels: string[], relative: boolean) {
    const sepCfg = vscode.workspace.getConfiguration('explorer').get<string>('copyRelativePathSeparator', 'auto');
    const sep = sepCfg === '/' || sepCfg === '\\' ? sepCfg : path.sep;
    const text = rels.map(rel => relative ? rel.split('/').join(sep) : this.uri(rel).fsPath).join('\n');
    await vscode.env.clipboard.writeText(text);
  }

  openToSide(rel: string) {
    return vscode.commands.executeCommand('vscode.open', this.uri(rel), { viewColumn: vscode.ViewColumn.Beside, preview: false });
  }
  /** "Abrir con…": el selector nativo de editores (texto, vista previa, editores de extensiones…). */
  async openWith(rel: string) {
    const uri = this.uri(rel);
    try {
      await vscode.commands.executeCommand('explorer.openWith', uri);
    } catch {
      // Respaldo: abrir el archivo y pedir a VS Code que lo reabra con otro editor.
      await vscode.commands.executeCommand('vscode.open', uri, { preview: false });
      await vscode.commands.executeCommand('workbench.action.reopenWithEditor');
    }
  }
  revealInOS(rel: string) { return vscode.commands.executeCommand('revealFileInOS', this.uri(rel)); }
  revealInNativeExplorer(rel: string) { return vscode.commands.executeCommand('revealInExplorer', this.uri(rel)); }
  async openInTerminal(rel: string) {
    const dir = await this.dirOf(rel);
    return vscode.commands.executeCommand('openInIntegratedTerminal', this.uri(dir));
  }
  async findInFolder(rel: string) {
    const dir = await this.dirOf(rel);
    return vscode.commands.executeCommand('workbench.action.findInFiles', { filesToInclude: dir ? `./${dir}` : '', triggerSearch: false });
  }

  /* ---------- traer archivos del sistema operativo ---------- */

  /**
   * Arrastrar desde el sistema: la vista no recibe rutas, solo contenidos. Primero avisa de qué
   * llega (importStart), aquí se resuelven los nombres que ya existen, y luego llegan los archivos
   * uno a uno (importFile) hasta importDone. El progreso se muestra como en el resto de VS Code.
   */
  private imports = new Map<number, { dir: string; rename: Record<string, string>; created: Set<string>; failed: number; chain: Promise<void>; finish?: () => void }>();

  async importStart(msg: { batch: number; target: string; top: string[]; count: number; size: number }) {
    const dir = await this.dirOf(msg.target ?? '');
    const MAX = 1024 * 1024 * 1024; // 1 GB por arrastre
    if (msg.size > MAX) {
      this.fail(t("That's {0} MB: too much to copy by dragging. Use 'Copy Files Here...' or your system's file manager.", (msg.size / 1048576).toFixed(0)));
      this.host.post({ type: 'importGo', batch: msg.batch, cancel: true });
      return;
    }
    const rename: Record<string, string> = {};
    for (const name of msg.top) {
      const target = this.join(dir, name);
      if (!await this.exists(target)) { rename[name] = name; continue; }
      const REPLACE = t('Replace'), BOTH = t('Keep Both');
      const pick = await vscode.window.showWarningMessage(
        t("'{0}' already exists in {1}. Do you want to replace it?", name, dir ? `'${posix.basename(dir)}'` : t('the project root')),
        { modal: true, detail: t('The current one will be moved to the Trash.') }, REPLACE, BOTH);
      if (!pick) { this.host.post({ type: 'importGo', batch: msg.batch, cancel: true }); return; }
      if (pick === REPLACE) {
        try { await vscode.workspace.fs.delete(this.uri(target), { recursive: true, useTrash: true }); }
        catch { await vscode.workspace.fs.delete(this.uri(target), { recursive: true, useTrash: false }); }
        rename[name] = name;
      } else {
        rename[name] = posix.basename(await this.freeName(dir, name));
      }
    }
    const state = { dir, rename, created: new Set<string>(), failed: 0, chain: Promise.resolve() } as { dir: string; rename: Record<string, string>; created: Set<string>; failed: number; chain: Promise<void>; finish?: () => void };
    this.imports.set(msg.batch, state);
    void vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: msg.count === 1 ? t('Copying 1 file into the project…') : t('Copying {0} files into the project…', msg.count) },
      () => new Promise<void>(resolve => { state.finish = resolve; }),
    );
    this.host.post({ type: 'importGo', batch: msg.batch, rename });
  }

  /** Nombre final dentro del proyecto, aplicando el cambio de nombre del primer nivel si lo hubo. */
  private importTarget(st: { dir: string; rename: Record<string, string> }, rel: string) {
    const [top, ...rest] = rel.split('/');
    return this.join(st.dir, [st.rename[top] ?? top, ...rest].join('/'));
  }

  // Los mensajes llegan en orden pero se atienden en paralelo: las escrituras se encadenan,
  // así "importDone" espera a que termine la última.
  importDirs(msg: { batch: number; dirs: string[] }) {
    const st = this.imports.get(msg.batch); if (!st) return;
    st.chain = st.chain.then(async () => {
      for (const d of msg.dirs ?? []) {
        try { await vscode.workspace.fs.createDirectory(this.uri(this.importTarget(st, d))); } catch { st.failed++; }
      }
    });
  }

  importFile(msg: { batch: number; rel: string; data: unknown }) {
    const st = this.imports.get(msg.batch); if (!st) return;
    st.chain = st.chain.then(() => this.writeImported(st, msg));
  }

  private async writeImported(st: { dir: string; rename: Record<string, string>; created: Set<string>; failed: number }, msg: { rel: string; data: unknown }) {
    const target = this.importTarget(st, msg.rel);
    const d = msg.data as any;
    const bytes = d instanceof Uint8Array ? d : d instanceof ArrayBuffer ? new Uint8Array(d) : ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : new Uint8Array(Object.values(d ?? {}) as number[]);
    try {
      const parent = posix.dirname(target);
      if (parent && parent !== '.') await vscode.workspace.fs.createDirectory(this.uri(parent));
      await vscode.workspace.fs.writeFile(this.uri(target), bytes);
      st.created.add(this.importTarget(st, msg.rel.split('/')[0]));
    } catch (e) {
      st.failed++;
      this.host.log.warn(`Could not copy '${msg.rel}': ${e instanceof Error ? e.message : e}`);
    }
  }

  async importDone(msg: { batch: number; skipped?: number }) {
    const st = this.imports.get(msg.batch); if (!st) return;
    await st.chain; // espera a que se escriba el último archivo
    this.imports.delete(msg.batch);
    st.finish?.();
    const created = [...st.created];
    for (const top of Object.values(st.rename)) created.push(this.join(st.dir, top));
    this.host.changed([...new Set(created)], []);
    const firstTop = Object.values(st.rename)[0];
    if (firstTop) this.host.post({ type: 'selectAfter', path: this.join(st.dir, firstTop) });
    const problems = st.failed + (msg.skipped ?? 0);
    if (problems) this.fail(problems === 1 ? t("1 item could not be copied. See 'Output → Glowpath'.") : t("{0} items could not be copied. See 'Output → Glowpath'.", problems));
  }

  /** Alternativa que siempre funciona: elegir archivos con el diálogo del sistema. */
  async importFromDialog(at: string) {
    const dir = await this.dirOf(at);
    const uris = await vscode.window.showOpenDialog({ canSelectMany: true, canSelectFiles: true, canSelectFolders: false, openLabel: t('Copy Here'), title: t('Copy Files to {0}', dir || t('the project root')) });
    if (!uris?.length) return;
    const created: string[] = [];
    for (const src of uris) {
      const name = posix.basename(src.path);
      let target = this.join(dir, name);
      if (await this.exists(target)) {
        const REPLACE = t('Replace'), BOTH = t('Keep Both');
        const pick = await vscode.window.showWarningMessage(t("'{0}' already exists. Do you want to replace it?", name), { modal: true }, REPLACE, BOTH);
        if (!pick) continue;
        if (pick === BOTH) target = await this.freeName(dir, name);
      }
      try { await vscode.workspace.fs.copy(src, this.uri(target), { overwrite: true }); created.push(target); }
      catch (e) { this.fail(t("Could not copy '{0}': {1}", name, String(e instanceof Error ? e.message : e))); }
    }
    this.host.changed(created, []);
    if (created.length) this.host.post({ type: 'selectAfter', path: created[0] });
  }

  /* ---------- comparar ---------- */
  compareTwo(a: string, b: string) {
    return vscode.commands.executeCommand('vscode.diff', this.uri(a), this.uri(b), `${posix.basename(a)} ↔ ${posix.basename(b)}`);
  }
  selectForCompare(rel: string) {
    this.compareLeft = this.uri(rel);
    void vscode.commands.executeCommand('setContext', 'glowpath.compareSelected', true);
  }
  compareWithSelected(rel: string) {
    if (!this.compareLeft) return;
    const right = this.uri(rel);
    return vscode.commands.executeCommand('vscode.diff', this.compareLeft, right, `${posix.basename(this.compareLeft.path)} ↔ ${posix.basename(right.path)}`);
  }
}
