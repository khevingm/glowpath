/**
 * Lee el tema de iconos de archivos activo en VS Code (workbench.iconTheme), sea cual sea
 * (Seti, Material Icon Theme, vscode-icons…), y lo prepara para el webview: definiciones de
 * iconos (imagen o carácter de fuente), fuentes y asociaciones por nombre, extensión y lenguaje.
 */
import * as vscode from 'vscode';
import * as path from 'path';
import { parseJsonc } from './graph';

type Assoc = Record<string, unknown>;

export interface IconThemeData {
  id: string;
  hidesExplorerArrows: boolean;
  /** id → { src (imagen) | char + font (fuente), color, size } */
  defs: Record<string, { src?: string; char?: string; font?: string; color?: string; size?: string }>;
  fonts: Array<{ id: string; src: string; format?: string; weight?: string; style?: string; size?: string }>;
  base: Assoc;
  light?: Assoc;
  highContrast?: Assoc;
  /** Para iconos por lenguaje (languageIds): extensión → lenguaje, nombre de archivo → lenguaje. */
  langByExt: Record<string, string>;
  langByName: Record<string, string>;
}

const ASSOC_KEYS = ['file', 'folder', 'folderExpanded', 'rootFolder', 'rootFolderExpanded', 'fileExtensions', 'fileNames', 'folderNames', 'folderNamesExpanded', 'rootFolderNames', 'rootFolderNamesExpanded', 'languageIds'];

function pickAssoc(src: any): Assoc | undefined {
  if (!src || typeof src !== 'object') return undefined;
  const out: Assoc = {};
  for (const k of ASSOC_KEYS) {
    const v = src[k];
    if (v == null) continue;
    // Las claves de nombres y extensiones se comparan en minúsculas, como hace VS Code.
    out[k] = typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([kk, vv]) => [kk.toLowerCase(), vv])) : v;
  }
  return out;
}

function decodeFontChar(c: string): string {
  if (/^\\[0-9a-fA-F]{1,6}$/.test(c)) return String.fromCodePoint(parseInt(c.slice(1), 16));
  return c;
}

/** Devuelve el tema preparado y la carpeta de la extensión que lo aporta (para permitir sus archivos en el webview). */
export async function loadIconTheme(webview: vscode.Webview): Promise<{ data?: IconThemeData; root?: vscode.Uri }> {
  const id = vscode.workspace.getConfiguration('workbench').get<string | null>('iconTheme', 'vs-seti');
  if (!id) return {}; // el usuario eligió "Ninguno"

  let themeUri: vscode.Uri | undefined, extRoot: vscode.Uri | undefined;
  for (const ext of vscode.extensions.all) {
    const t = (ext.packageJSON?.contributes?.iconThemes as any[] | undefined)?.find(x => x.id === id);
    if (t) { themeUri = vscode.Uri.joinPath(ext.extensionUri, t.path); extRoot = ext.extensionUri; break; }
  }
  if (!themeUri || !extRoot) return {};

  let json: any;
  try { json = parseJsonc(new TextDecoder().decode(await vscode.workspace.fs.readFile(themeUri))); }
  catch { return {}; }

  const themeDir = vscode.Uri.joinPath(themeUri, '..');
  const toWeb = (rel: string) => webview.asWebviewUri(vscode.Uri.joinPath(themeDir, ...path.posix.normalize(rel).split('/'))).toString();

  const defs: IconThemeData['defs'] = {};
  for (const [k, d] of Object.entries<any>(json.iconDefinitions ?? {})) {
    if (d.iconPath) defs[k] = { src: toWeb(d.iconPath) };
    else if (d.fontCharacter) defs[k] = { char: decodeFontChar(d.fontCharacter), font: d.fontId, color: d.fontColor, size: d.fontSize };
  }
  const fonts: IconThemeData['fonts'] = (json.fonts ?? []).map((f: any) => ({
    id: f.id, src: f.src?.[0]?.path ? toWeb(f.src[0].path) : '', format: f.src?.[0]?.format,
    weight: f.weight, style: f.style, size: f.size,
  })).filter((f: any) => f.src);

  const langByExt: Record<string, string> = {}, langByName: Record<string, string> = {};
  for (const ext of vscode.extensions.all) {
    for (const lang of (ext.packageJSON?.contributes?.languages as any[] | undefined) ?? []) {
      for (const e of lang.extensions ?? []) { const k = String(e).replace(/^\./, '').toLowerCase(); if (!(k in langByExt)) langByExt[k] = lang.id; }
      for (const n of lang.filenames ?? []) { const k = String(n).toLowerCase(); if (!(k in langByName)) langByName[k] = lang.id; }
    }
  }

  return {
    root: extRoot,
    data: {
      id,
      hidesExplorerArrows: !!json.hidesExplorerArrows,
      defs, fonts,
      base: pickAssoc(json) ?? {},
      light: pickAssoc(json.light),
      highContrast: pickAssoc(json.highContrast),
      langByExt, langByName,
    },
  };
}
