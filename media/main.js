// Glowpath: webview de la barra lateral.
// Recibe el grafo desde la extensión y dibuja el árbol con tuberías (jerarquía) y arcos (imports).
(function () {
  const vscode = acquireVsCodeApi();
  // Idioma: VS Code pone su idioma en <html lang>. Base en inglés; traducción al español.
  const I18N_ES = {
    "Code": "Código",
    "Test": "Test",
    "Configuration": "Configuración",
    "Styles": "Estilos",
    "Documentation": "Documentación",
    "Asset": "Recurso",
    "File": "Archivo",
    "entry": "entrada",
    "No file imports it": "Ningún archivo lo importa",
    "orphan": "huérfano",
    "Imports {0} file(s) from this collapsed folder": "Importa {0} archivo(s) de esta carpeta cerrada",
    "{0} file(s) in this collapsed folder use it": "{0} archivo(s) de esta carpeta cerrada lo usan",
    "Project root folder.": "Carpeta raíz del proyecto.",
    "Its contents load when you open it and its imports are not analyzed.": "Su contenido se carga al abrirla y sus imports no se analizan.",
    "Neon mint": "Menta neón",
    "Neon fuchsia": "Fucsia neón",
    "Neon green": "Verde neón",
    "Electric blue": "Azul eléctrico",
    "Violet": "Violeta",
    "Magenta": "Magenta",
    "Cyan": "Cian",
    "Neon pink": "Rosa neón",
    "Lime": "Lima",
    "Neon color": "Color del neón",
    "Location": "Ubicación",
    "Uses": "Usa",
    "Used by": "Lo usan",
    "Show details": "Mostrar detalle",
    "Hide details": "Ocultar detalle",
    "Show or hide details": "Mostrar u ocultar el detalle",
    "root": "raíz",
    "Show {0} more": "Ver {0} más",
    "Entry point": "Punto de entrada",
    "Widely used · {0} files depend on it": "Muy usado · {0} dependen de él",
    "Also uses 1 external package (npm or others).": "También usa 1 paquete externo (npm u otros).",
    "Also uses {0} external packages (npm or others).": "También usa {0} paquetes externos (npm u otros).",
    "Analyzing the project imports… Connections will appear in a few seconds.": "Analizando los imports del proyecto… Las conexiones aparecerán en unos segundos.",
    "Doesn't import any project file.": "No importa ningún archivo del proyecto.",
    "No file imports it.": "Ningún archivo lo importa.",
    "Project": "Proyecto",
    "files": "archivos",
    "folders": "carpetas",
    "imports": "imports",
    "The project is very large: some folders will be loaded and analyzed when you open them. You can raise the limit with the 'glowpath.maxFiles' setting.": "El proyecto es muy grande: algunas carpetas se cargarán y analizarán al abrirlas. Puedes subir el límite en el ajuste «glowpath.maxFiles».",
    "Entry points": "Puntos de entrada",
    "None detected.": "No se detectó ninguno.",
    "Click a file to see where it comes from and what it connects to.": "Haz clic en un archivo para ver de dónde viene y con qué está conectado.",
    "Analyzing {0}…": "Analizando {0}…",
    "Open a folder to see its file map.": "Abre una carpeta para ver su mapa de archivos.",
    "Contains files with errors": "Contiene archivos con errores",
    "Contains files with warnings": "Contiene archivos con advertencias",
    "{0} error(s)": "{0} error(es)",
    "{0} warning(s)": "{0} advertencia(s)",
    "Modified": "Modificado",
    "Added": "Añadido",
    "Untracked": "Sin seguimiento",
    "Deleted": "Eliminado",
    "Renamed": "Cambiado de nombre",
    "Conflict": "Conflicto",
    "(staged)": "(preparado)",
    "{0} items": "{0} elementos",
    "Drop to copy into {0}": "Soltar para copiar en {0}"
  };
  const LANG_ES = /^es\b/i.test(document.documentElement.lang || '');
  const t = (s, ...a) => ((LANG_ES && I18N_ES[s]) || s).replace(/\{(\d+)\}/g, (_, i) => String(a[i]));
  const ROW = 22, PAD = 16, IND = 14, MAX_LIST = 8;
  const ROLE_LABEL = { code: t('Code'), test: t('Test'), config: t('Configuration'), style: t('Styles'), docs: t('Documentation'), asset: t('Asset'), other: t('File') };
  const EXT_TAG = { tsx: 'TSX', ts: 'TS', jsx: 'JSX', js: 'JS', mjs: 'MJS', cjs: 'CJS', mts: 'MTS', json: '{ }', jsonc: '{ }', md: 'MD', mdx: 'MDX', css: 'CSS', scss: 'SCSS', sass: 'SASS', less: 'LESS', html: 'HTML', htm: 'HTML', svg: 'SVG', py: 'PY', vue: 'VUE', svelte: 'SV', yml: 'YML', yaml: 'YML', toml: 'TOML', png: 'IMG', jpg: 'IMG', jpeg: 'IMG', gif: 'IMG', webp: 'IMG', ico: 'ICO', lock: 'LOCK', txt: 'TXT', sh: 'SH', ps1: 'PS1' };

  const $ = id => document.getElementById(id);
  const rowsEl = $('rows'), svg = $('pipes'), treeEl = $('tree'), msgEl = $('msg'), detailEl = $('detail');
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');

  const saved = vscode.getState() || {};
  const state = {
    sel: saved.sel || null,
    focus: saved.focus || '',
    open: new Set(saved.open || ['']),
    hadSaved: !!saved.open,
    detailMin: !!saved.detailMin,
    detailH: typeof saved.detailH === 'number' ? saved.detailH : null, // alto elegido arrastrando el borde
    expanded: new Set(),
    prev: new Set(),
    lastSel: undefined,
    w: 0,
    animations: true,
  };
  let model = null;
  // Apertura directa: cada archivo lleva encima un enlace "command:" invisible. Al hacer clic
  // en él, lo atiende la propia interfaz de VS Code, sin pasar por el proceso de extensiones
  // (que comparten TypeScript, ESLint, Git…). VS Code solo acepta clics reales del usuario.
  let fastOpen = false, rootUri = null;
  const directLinks = () => fastOpen && !!rootUri;
  function openHref(id) {
    const uri = { scheme: rootUri.scheme, authority: rootUri.authority, path: `${rootUri.path}/${id}` };
    return 'command:_workbench.open?' + encodeURIComponent(JSON.stringify([uri, [-1, { preserveFocus: true }]]));
  }
  let userPick = { id: null, t: 0 };

  const animOn = () => state.animations && !reduce.matches;
  const syncAnimClass = () => document.body.classList.toggle('no-anim', !animOn());
  reduce.addEventListener?.('change', syncAnimClass);
  const save = () => vscode.setState({ sel: state.sel, focus: state.focus, open: [...state.open], detailMin: state.detailMin, detailH: state.detailH });

  /* ---------- modelo ---------- */
  function buildModel(data) {
    const nodes = new Map();
    const root = { id: '', name: data.rootName, type: 'dir', depth: 0, parent: null, children: [] };
    nodes.set('', root);
    const ensureDir = path => {
      if (nodes.has(path)) return nodes.get(path);
      const i = path.lastIndexOf('/');
      const parent = i < 0 ? root : ensureDir(path.slice(0, i));
      const n = { id: path, name: path.slice(i + 1), type: 'dir', depth: parent.depth + 1, parent, children: [] };
      parent.children.push(n); nodes.set(path, n); return n;
    };
    // Todas las carpetas, también las vacías y las que se cargan al abrirlas.
    for (const [p, lazy, heavy] of data.folders || []) {
      const d = ensureDir(p);
      d.lazy = !!lazy; d.heavy = !!heavy;
    }
    for (const f of data.files) {
      const i = f.p.lastIndexOf('/');
      const parent = i < 0 ? root : ensureDir(f.p.slice(0, i));
      const n = { id: f.p, name: f.p.slice(i + 1), type: 'file', depth: parent.depth + 1, parent, role: f.role, desc: f.desc, imports: f.imports, external: f.external, importedBy: [] };
      parent.children.push(n); nodes.set(f.p, n);
    }
    nodes.forEach(n => { if (n.type === 'file') n.imports.forEach(t => nodes.get(t)?.importedBy.push(n.id)); });
    (function sort(n) {
      n.children.sort((a, b) => a.type !== b.type ? (a.type === 'dir' ? -1 : 1) : a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
      n.children.forEach(c => c.children && sort(c));
    })(root);
    return { root, nodes, entries: new Set(data.entries), parents: data.parents, dirs: data.dirs, truncated: data.truncated, partial: !!data.partial };
  }

  const extOf = n => n.name.includes('.') ? n.name.split('.').pop().toLowerCase() : '';
  const tagOf = n => EXT_TAG[extOf(n)] || extOf(n).slice(0, 4).toUpperCase();
  const isEntry = n => model.entries.has(n.id);
  const isOrphan = n => !model.partial && n.type === 'file' && n.role === 'code' && model.entries.size > 0 && !isEntry(n) &&
    n.importedBy.length === 0 && /^(tsx?|jsx?|mjs|cjs|vue|svelte|py)$/.test(extOf(n)) && !n.name.endsWith('.d.ts');
  const dirLabel = id => id === '' ? model.root.name + '/' : id + '/';

  /* ---------- geometría ---------- */
  function visible() {
    const out = [];
    (function walk(n) { out.push(n); if (n.type === 'dir' && state.open.has(n.id)) n.children.forEach(walk); })(model.root);
    return out;
  }
  const x0 = d => PAD + d * IND;
  function pipeD(p, c, idx) {
    const tx = x0(p.depth) + 5, py = idx.get(p.id) * ROW + ROW / 2 + 6, cy = idx.get(c.id) * ROW + ROW / 2, r = 5, ex = x0(c.depth) - 1;
    return `M${tx} ${py} V${cy - r} Q${tx} ${cy} ${tx + r} ${cy} H${ex}`;
  }
  const gPipes = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  const gLit = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  const pushTo = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };
  const rowFor = id => rowsEl.querySelector(`[data-id="${CSS.escape(id)}"]`);

  /* ---------- render del árbol ---------- */
  function render(opts = {}) {
    if (!model) return;
    if (editing) { deferredRender = true; return; }
    msgEl.hidden = true;
    const hadFocus = rowsEl.contains(document.activeElement);
    const list = visible();
    const idx = new Map(list.map((n, i) => [n.id, i]));
    const repOf = id => { let n = model.nodes.get(id); while (n && !idx.has(n.id)) n = n.parent; return n || model.root; };
    const sel = state.sel != null ? model.nodes.get(state.sel) : null;
    const selVis = sel ? repOf(sel.id) : null;
    const anc = []; if (selVis) for (let p = selVis; p; p = p.parent) anc.unshift(p);
    const ancSet = new Set(anc.map(n => n.id));
    const outR = new Map(), inR = new Map();
    const showRelations = !!sel && sel.type === 'file' && selVis === sel;
    if (showRelations) {
      sel.imports.forEach(t => pushTo(outR, repOf(t).id, t));
      sel.importedBy.forEach(t => pushTo(inR, repOf(t).id, t));
    }
    // Carpetas que llevan a un archivo relacionado: no se atenúan, para que se lea el camino.
    const relAnc = new Set();
    for (const id of [...outR.keys(), ...inR.keys()]) for (let p = model.nodes.get(id).parent; p; p = p.parent) relAnc.add(p.id);

    let k = 0; const kOf = new Map();
    const cascade = animOn() && !opts.quiet;
    const W = treeEl.clientWidth;
    const listKey = list.map(n => n.id).join('\n');
    // Camino rápido: si las filas visibles no cambian, solo se actualizan clases (sin reconstruir el DOM).
    const sameRows = listKey === state.listKey && rowsEl.children.length === list.length;

    const rowClass = n => {
      const c = ['row', n.type];
      if (n === model.root) c.push('root');
      if (n.type === 'dir' && state.open.has(n.id)) c.push('open');
      if (cutSet.has(n.id)) c.push('cut');
      if (multi.size > 1 && multi.has(n.id)) c.push('multi');
      if (selVis && n.id === selVis.id) c.push('sel'); else if (ancSet.has(n.id)) c.push('anc');
      if (outR.has(n.id)) c.push('out'); else if (inR.has(n.id)) c.push('in');
      if (showRelations && !relAnc.has(n.id) && !c.some(x => x === 'sel' || x === 'anc' || x === 'out' || x === 'in')) c.push('dim');
      const dc = decoClass(n); if (dc) c.push(dc);
      return c;
    };
    const rowChips = n => {
      let chips = '';
      if (n.type === 'file' && isEntry(n)) chips += `<span class="chip c-entry">${t('entry')}</span>`;
      if (isOrphan(n)) chips += `<span class="chip c-orphan" title="${t('No file imports it')}">${t('orphan')}</span>`;
      if (n.type === 'dir') {
        if (outR.has(n.id)) chips += `<span class="chip c-out" title="${t('Imports {0} file(s) from this collapsed folder', outR.get(n.id).length)}">+${outR.get(n.id).length}</span>`;
        if (inR.has(n.id)) chips += `<span class="chip c-in" title="${t('{0} file(s) in this collapsed folder use it', inR.get(n.id).length)}">+${inR.get(n.id).length}</span>`;
      }
      return chips + decoBadge(n);
    };

    if (sameRows) {
      const els = rowsEl.children;
      list.forEach((n, i) => {
        const el = els[i];
        const cls = rowClass(n).join(' ');
        if (el.className !== cls) el.className = cls;
        const selAttr = String(n.id === state.sel);
        if (el.getAttribute('aria-selected') !== selAttr) el.setAttribute('aria-selected', selAttr);
        const ti = n.id === state.focus ? 0 : -1;
        if (el.tabIndex !== ti) el.tabIndex = ti;
        const chips = rowChips(n), box = el.querySelector(".chips"); // no lastElementChild: el último es el enlace invisible
        if (box.innerHTML !== chips) box.innerHTML = chips;
      });
    } else {
      rowsEl.innerHTML = list.map(n => {
        const isNew = cascade && !state.prev.has(n.id);
        if (isNew) kOf.set(n.id, Math.min(k++, 40));
        const c = rowClass(n);
        if (isNew) c.push('enter');
        const sock = n.type === 'dir'
          ? (iconTheme && iconTheme.hidesExplorerArrows ? '<span class="sock"></span>' : '<span class="sock chev"><svg viewBox="0 0 10 10"><path d="M3.5 2 L7 5 L3.5 8"/></svg></span>')
          : '<span class="sock dot"></span>';
        // Con tema de iconos de VS Code se usa su icono; si no hay tema, la etiqueta de tipo (TS, JS…).
        const tag = iconTheme ? iconHtml(n) : n.type === 'file' ? `<span class="tag r-${n.role}">${esc(tagOf(n))}</span>` : '';
        const title = n.type === 'dir'
          ? (n === model.root ? t('Project root folder.') : (model.dirs[n.id] || dirLabel(n.id)) + (n.heavy ? ' ' + t('Its contents load when you open it and its imports are not analyzed.') : ''))
          : (n.desc || n.id);
        return `<div class="${c.join(' ')}" role="treeitem" aria-level="${n.depth + 1}"${n.type === 'dir' ? ` aria-expanded="${state.open.has(n.id)}"` : ''} aria-selected="${n.id === state.sel}" tabindex="${n.id === state.focus ? 0 : -1}" data-id="${esc(n.id)}" title="${esc(title)}"${n === model.root ? '' : ' draggable="true"'} data-vscode-context="${esc(JSON.stringify({ webviewSection: n === model.root ? 'root' : n.type === 'dir' ? 'folder' : 'file', path: n.id, preventDefaultContextMenuItems: true }))}" style="padding-left:${x0(n.depth)}px;--k:${kOf.get(n.id) || 0}">${sock}${tag}<span class="name">${esc(n.name)}${n.type === 'dir' && n !== model.root ? '/' : ''}</span><span class="chips">${rowChips(n)}</span>${n.type === 'file' && directLinks() ? `<a class="hit" href="${esc(openHref(n.id))}" tabindex="-1" aria-hidden="true"></a>` : ''}</div>`;
      }).join('');
    }
    if (!rowsEl.querySelector('[tabindex="0"]') && rowsEl.firstElementChild) rowsEl.firstElementChild.tabIndex = 0;

    const anim = opts.lit && animOn() ? ' anim' : '';
    const H = list.length * ROW;
    // Tuberías grises: solo se redibujan si cambian las filas o el ancho.
    if (!sameRows || W !== state.w || !gPipes.isConnected) {
      svg.setAttribute('width', W); svg.setAttribute('height', H); svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
      let p = '';
      for (const n of list) {
        if (!n.parent) continue;
        const isNew = kOf.has(n.id);
        p += `<path class="pipe${isNew ? ' enter' : ''}" pathLength="1" style="--k:${kOf.get(n.id) || 0}" d="${pipeD(n.parent, n, idx)}"/>`;
      }
      gPipes.innerHTML = p;
      if (!gPipes.isConnected) svg.append(gPipes, gLit);
    }
    state.w = W; state.listKey = listKey;

    // Capa encendida: el resplandor es un trazo ancho y translúcido debajo (sin filtros, muy barato).
    let s = '';
    anc.forEach((n, step) => {
      if (!n.parent) return;
      const d = pipeD(n.parent, n, idx), dl = (step - 1) * 110;
      s += `<path class="halo${anim}" pathLength="1" style="--dl:${dl}ms" d="${d}"/><path class="lit${anim}" pathLength="1" style="--dl:${dl}ms" d="${d}"/>`;
      // Bolitas de luz: un anillo del color del fondo debajo y la bolita encima, sincronizados.
      // Así se ven sobre cualquier tono, incluso en neones muy claros (cian, lima…).
      const pdl = anim ? dl + 180 : 0;
      s += `<path class="pulse-ring" style="--dl:${pdl}ms" d="${d}"/><path class="pulse" style="--dl:${pdl}ms" d="${d}"/>`;
    });
    gLit.innerHTML = s;
    state.prev = new Set(list.map(n => n.id));

    if (hadFocus) { const r = rowFor(state.focus); if (r) r.focus({ preventScroll: true }); }
    refreshGlass();
    renderDetail(sel);
    save();
  }

  /* ---------- panel de detalle ---------- */
  const NEONS = [['menta', t('Neon mint'), '#06ffa5'], ['fucsia', t('Neon fuchsia'), '#d9048e'], ['verde', t('Neon green'), '#39ff14'], ['azul', t('Electric blue'), '#0034ff'], ['violeta', t('Violet'), '#8338ec'], ['magenta', t('Magenta'), '#ff00ff'], ['cian', t('Cyan'), '#00ffff'], ['rosa', t('Neon pink'), '#ff0080'], ['lima', t('Lime'), '#c6ff33']];
  const neonPicker = `<span class="neon-pick" role="radiogroup" aria-label="${t('Neon color')}">${NEONS.map(([v, label, hex]) => `<button type="button" class="swatch" data-neon-pick="${v}" title="${label}" aria-label="${label}" style="--c:${hex}"></button>`).join('')}</span>`;
  const legend = `<div class="legend"><span><i class="sw flow"></i>${t('Location')}</span><span><i class="sw out"></i>${t('Uses')}</span><span><i class="sw in"></i>${t('Used by')}</span>${neonPicker}</div>`;
  const minBtn = `<button class="iconbtn" type="button" data-act="min" title="${state.detailMin ? t('Show details') : t('Hide details')}" aria-label="${t('Show or hide details')}"><svg viewBox="0 0 16 16"><path d="M4 6l4 4 4-4"/></svg></button>`;

  function depList(ids, kind) {
    const all = ids.slice().sort((a, b) => a.localeCompare(b));
    const showAll = state.expanded.has(kind) || all.length <= MAX_LIST;
    const shown = showAll ? all : all.slice(0, MAX_LIST - 1);
    const items = shown.map(id => {
      const n = model.nodes.get(id);
      const where = n.parent.id ? n.parent.id + '/' : t('root');
      return `<li class="${kind}"><button type="button" data-go="${esc(id)}" title="${esc(id)}"><span class="fn">${esc(n.name)}</span><span class="fp">${esc(where)}</span></button></li>`;
    }).join('');
    const more = showAll ? '' : `<li><button class="more" type="button" data-more="${kind}">${t('Show {0} more', all.length - shown.length)}</button></li>`;
    return `<ul class="deps">${items}${more}</ul>`;
  }

  function renderDetail(sel) {
    let h;
    if (sel && sel.type === 'file') {
      const badges = [];
      if (isEntry(sel)) badges.push(`<span class="badge b-entry">${t('Entry point')}</span>`);
      if (sel.importedBy.length >= 5) badges.push(`<span class="badge b-hot">${t('Widely used · {0} files depend on it', sel.importedBy.length)}</span>`);
      if (sel.role === 'test') badges.push(`<span class="badge b-test">${t('Test')}</span>`);
      const ext = sel.external ? `<p class="note">${sel.external === 1 ? t('Also uses 1 external package (npm or others).') : t('Also uses {0} external packages (npm or others).', sel.external)}</p>` : '';
      const head = `<div class="d-head"><div><p class="eyebrow">${ROLE_LABEL[sel.role] || t('File')}${tagOf(sel) ? ' · ' + esc(tagOf(sel)) : ''}</p><p class="d-name">${esc(sel.name)}</p><p class="d-path">${esc(sel.id)}</p></div>${minBtn}</div>`;
      h = model.partial
        ? `${head}${sel.desc ? `<p class="d-desc">${esc(sel.desc)}</p>` : ''}<p class="note">${t('Analyzing the project imports… Connections will appear in a few seconds.')}</p>${legend}`
        : `${head}
        ${badges.length ? `<div class="badges">${badges.join('')}</div>` : ''}
        ${sel.desc ? `<p class="d-desc">${esc(sel.desc)}</p>` : ''}
        <section class="d-sec"><h3><i class="sw out"></i>${t('Uses')} <b>${sel.imports.length}</b></h3>${sel.imports.length ? depList(sel.imports, 'out') : `<p class="empty">${t("Doesn't import any project file.")}</p>`}${ext}</section>
        <section class="d-sec"><h3><i class="sw in"></i>${t('Used by')} <b>${sel.importedBy.length}</b></h3>${sel.importedBy.length ? depList(sel.importedBy, 'in') : `<p class="empty">${t('No file imports it.')}</p>`}</section>
        ${legend}`;
    } else {
      let files = 0, dirs = 0, links = 0;
      model.nodes.forEach(n => { if (n.type === 'file') { files++; links += n.imports.length; } else dirs++; });
      const entries = [...model.entries];
      h = `<div class="d-head"><div><p class="eyebrow">${t('Project')}</p><p class="d-name">${esc(model.root.name)}</p></div>${minBtn}</div>
        <div class="stats"><div><b>${files}</b><span>${t('files')}</span></div><div><b>${dirs - 1}</b><span>${t('folders')}</span></div><div><b>${links}</b><span>${t('imports')}</span></div></div>
        ${model.truncated ? `<p class="note">${t("The project is very large: some folders will be loaded and analyzed when you open them. You can raise the limit with the 'glowpath.maxFiles' setting.")}</p>` : ''}
        <section class="d-sec"><h3><i class="sw flow"></i>${t('Entry points')}</h3>${entries.length ? `<ol class="chain">${entries.map(id => `<li><button type="button" class="link" data-go="${esc(id)}" title="${esc(id)}">${esc(model.nodes.get(id)?.name || id)}</button></li>`).join('')}</ol>` : `<p class="empty">${t('None detected.')}</p>`}</section>
        <p class="note">${t('Click a file to see where it comes from and what it connects to.')}</p>
        ${legend}`;
    }
    const changed = state.lastSel !== (sel ? sel.id : null);
    detailEl.innerHTML = `<div class="detail-in${changed && animOn() ? ' swap' : ''}">${h}</div>`;
    detailEl.classList.toggle('min', state.detailMin);
    applyDetailHeight();
    state.lastSel = sel ? sel.id : null;
  }

  /* ---------- acciones ---------- */
  function select(id, { open = false, pin = false } = {}) {
    const n = model && model.nodes.get(id);
    if (!n) return;
    for (let p = n.parent; p; p = p.parent) state.open.add(p.id);
    // Primero se abre el archivo (como el explorador nativo); el dibujo va en el siguiente fotograma.
    if (open) requestOpen(id, pin);
    const same = state.sel === id;
    state.focus = id;
    if (same) return;
    state.sel = id;
    state.expanded.clear();
    // Feedback inmediato en la fila pulsada, sin esperar al render completo.
    const prevSel = rowsEl.querySelector('.row.sel'); if (prevSel) prevSel.classList.remove('sel');
    const now = rowFor(id); if (now) now.classList.add('sel');
    if (open) {
      // La animación espera a que el editor confirme la apertura, para no competir con ella.
      awaitingOpen = id;
      clearTimeout(openFallback);
      openFallback = setTimeout(() => { if (awaitingOpen === id) { awaitingOpen = null; scheduleRender(id); } }, 400);
    } else {
      scheduleRender(id);
    }
  }
  let awaitingOpen = null, openFallback = 0;

  // Varios clics seguidos dentro del mismo fotograma: solo se dibuja el último.
  let renderFrame = 0;
  function scheduleRender(scrollTo) {
    cancelAnimationFrame(renderFrame);
    renderFrame = requestAnimationFrame(() => {
      renderFrame = 0;
      render({ lit: true });
      const r = scrollTo && rowFor(scrollTo); if (r) r.scrollIntoView({ block: 'nearest' });
    });
  }

  function toggle(id, force) {
    state.focus = id;
    const isOpen = state.open.has(id);
    if ((force === true && isOpen) || (force === false && !isOpen)) return;
    if (isOpen) {
      state.open.delete(id);
      const pre = id === '' ? '' : id + '/';
      let leaving = 0;
      if (animOn()) rowsEl.querySelectorAll('.row').forEach(r => { const rid = r.dataset.id; if (rid !== id && rid.startsWith(pre)) { r.classList.add('leave'); leaving++; } });
      setTimeout(() => render({}), leaving ? 170 : 0);
    } else {
      state.open.add(id);
      const n = model.nodes.get(id);
      if (n && n.lazy) requestExpand(id);
      render({});
    }
  }

  // Carpetas que se cargan al abrirlas: se pide su contenido a la extensión.
  const expanding = new Set();
  function requestExpand(id) {
    if (expanding.has(id)) return;
    expanding.add(id);
    vscode.postMessage({ type: 'expand', path: id });
  }
  // Archivo abierto en el editor que está dentro de una carpeta aún sin cargar.
  let pendingSelect = null;
  function revealUnknown(path) {
    pendingSelect = path;
    const parts = path.split('/');
    for (let i = parts.length - 1; i > 0; i--) {
      const d = model.nodes.get(parts.slice(0, i).join('/'));
      if (d) { if (d.lazy) { state.open.add(d.id); requestExpand(d.id); } else pendingSelect = null; return; }
    }
    pendingSelect = null;
  }

  // Los archivos se abren al PULSAR el botón (no al soltarlo): se gana el tiempo que dura el clic.
  let openedOnDown = null;
  rowsEl.addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
    if (directLinks()) return; // con apertura directa, abre el enlace real al hacer clic
    const r = e.target.closest('.row'); if (!r) return;
    const n = model.nodes.get(r.dataset.id);
    if (!n || n.type !== 'file') return;
    openedOnDown = n.id;
    userPick = { id: n.id, t: Date.now() };
    select(n.id, { open: true });
  });
  // Con Ctrl/Cmd o Mayús, el enlace invisible de apertura directa no debe abrir el archivo:
  // se le quita el destino mientras dura el clic.
  rowsEl.addEventListener('pointerdown', e => {
    if (!(e.ctrlKey || e.metaKey || e.shiftKey)) return;
    const a = e.target.closest('a.hit'); if (!a) return;
    const href = a.getAttribute('href'); a.removeAttribute('href');
    setTimeout(() => { if (a.isConnected) a.setAttribute('href', href); }, 400);
  }, true);
  rowsEl.addEventListener('click', e => {
    const r = e.target.closest('.row'); if (!r || r.classList.contains('editing')) return;
    const n = model.nodes.get(r.dataset.id);
    if (!n) return;
    if ((e.ctrlKey || e.metaKey) && n !== model.root) { e.preventDefault(); e.stopPropagation(); toggleMulti(n.id); return; }
    if (e.shiftKey && n !== model.root) { e.preventDefault(); e.stopPropagation(); rangeSelect(n.id); return; }
    setSingle(n.id);
    if (n.type === 'dir') { toggle(n.id); return; }
    if (openedOnDown === n.id) { openedOnDown = null; return; } // ya se abrió al pulsar
    userPick = { id: n.id, t: Date.now() };
    if (e.target.closest('a.hit')) {
      // El clic real sobre el enlace lo atiende VS Code directamente (apertura directa).
      // Aquí solo se marca la selección y se avisa a la extensión para comprobar que abrió.
      vscode.postMessage({ type: 'fastOpen', path: n.id, pin: false, t: Date.now() });
      select(n.id);
      return;
    }
    select(n.id, { open: true });
  });
  rowsEl.addEventListener('dblclick', e => {
    const r = e.target.closest('.row'); if (!r) return;
    const n = model.nodes.get(r.dataset.id);
    if (n.type === 'file') requestOpen(n.id, true);
  });

  // Como el explorador nativo: como mucho UNA apertura en curso y solo la ÚLTIMA en espera.
  // Si haces varios clics seguidos, los archivos intermedios se descartan en lugar de hacer cola.
  let inFlight = null, queuedOpen = null, inFlightTimer = 0;
  function requestOpen(id, pin) {
    const req = { id, pin: !!pin, t: Date.now() };
    if (inFlight) { queuedOpen = req; return; }
    sendOpen(req);
  }
  function sendOpen(req) {
    inFlight = req.id;
    vscode.postMessage({ type: 'open', path: req.id, pin: req.pin, t: req.t });
    clearTimeout(inFlightTimer);
    inFlightTimer = setTimeout(openSettled, 1500); // por si nunca llega la confirmación
  }
  function openSettled() {
    inFlight = null;
    clearTimeout(inFlightTimer);
    if (queuedOpen) { const q = queuedOpen; queuedOpen = null; sendOpen(q); }
  }
  rowsEl.addEventListener('keydown', e => {
    const r = e.target.closest('.row'); if (!r) return;
    const n = model.nodes.get(r.dataset.id);
    const rows = [...rowsEl.querySelectorAll('.row')]; const i = rows.indexOf(r);
    const move = j => { const t = rows[Math.max(0, Math.min(rows.length - 1, j))]; rows.forEach(x => x.tabIndex = -1); t.tabIndex = 0; t.focus(); state.focus = t.dataset.id; };
    if (e.shiftKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      // Mayús+flechas amplía la selección desde el ancla
      e.preventDefault();
      if (!anchorId) anchorId = n.id;
      move(i + (e.key === 'ArrowDown' ? 1 : -1));
      rangeSelect(state.focus, true);
    }
    else if (e.key === 'ArrowDown') { e.preventDefault(); move(i + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(i - 1); }
    else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      multi = new Set(rows.map(x => x.dataset.id).filter(id => id !== '')); applyMulti();
    }
    else if (e.key === 'Escape' && multi.size > 1) { e.preventDefault(); setSingle(n.id); }
    else if (e.key === 'Home') { e.preventDefault(); move(0); }
    else if (e.key === 'End') { e.preventDefault(); move(rows.length - 1); }
    else if (e.key === 'ArrowRight' && n.type === 'dir') { e.preventDefault(); if (!state.open.has(n.id)) toggle(n.id, true); else move(i + 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); if (n.type === 'dir' && state.open.has(n.id)) toggle(n.id, false); else if (n.parent) move(rows.indexOf(rowFor(n.parent.id))); }
    else if (e.key === 'Enter') { e.preventDefault(); n.type === 'dir' ? toggle(n.id) : select(n.id, { open: true, pin: true }); }
    else if (e.key === ' ') { e.preventDefault(); n.type === 'dir' ? toggle(n.id) : select(n.id, { open: true }); }
    else if (e.key === 'F2' && n !== model.root) { e.preventDefault(); startEdit({ mode: 'rename', path: n.id }); }
    else if (e.key === 'Delete' && n !== model.root) { e.preventDefault(); vscode.postMessage({ type: 'delete', paths: targetsFor(n.id) }); }
    else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 'c' || e.key === 'x') && n !== model.root) { e.preventDefault(); vscode.postMessage({ type: 'copy', paths: targetsFor(n.id), cut: e.key === 'x' }); }
    else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key === 'v') { e.preventDefault(); vscode.postMessage({ type: 'paste', path: n.id }); }
  });
  detailEl.addEventListener('click', e => {
    const go = e.target.closest('[data-go]');
    if (go) { userPick = { id: go.dataset.go, t: Date.now() }; select(go.dataset.go, { open: true }); return; }
    const more = e.target.closest('[data-more]');
    if (more) { state.expanded.add(more.dataset.more); renderDetail(model.nodes.get(state.sel)); return; }
    const pick = e.target.closest('[data-neon-pick]');
    if (pick) { chosenNeon = pick.dataset.neonPick; applyNeon(); vscode.postMessage({ type: 'setNeon', value: pick.dataset.neonPick }); return; }
    if (e.target.closest('[data-act="min"]')) { state.detailMin = !state.detailMin; detailEl.classList.toggle('min', state.detailMin); applyDetailHeight(); save(); }
  });

  /* ---------- cristal líquido del hover ---------- */
  const glass = $('glass');
  let glassId = null, glassTop = null;
  function moveGlass(row, clientX) {
    if (!row) { glass.classList.remove('on'); glassId = null; return; }
    const rect = treeEl.getBoundingClientRect();
    if (clientX != null) glass.style.setProperty('--mx', `${Math.round(clientX - rect.left)}px`);
    glass.classList.toggle('t-out', row.classList.contains('out'));
    glass.classList.toggle('t-in', row.classList.contains('in'));
    if (row.dataset.id === glassId) return;
    const top = row.offsetTop;
    const wasOn = glass.classList.contains('on') && glassTop != null;
    glassId = row.dataset.id;
    if (!wasOn) {
      // Primera aparición: aparece en su sitio, sin deslizarse desde la última fila.
      glass.style.transition = 'opacity .18s ease';
      requestAnimationFrame(() => requestAnimationFrame(() => { glass.style.transition = ''; }));
    }
    glass.style.top = top + 'px';
    glass.classList.add('on');
    glassTop = top;
  }
  rowsEl.addEventListener('pointermove', e => moveGlass(e.target.closest('.row'), e.clientX));
  rowsEl.addEventListener('pointerleave', () => moveGlass(null));
  const refreshGlass = () => { if (glassId != null) { const r = rowFor(glassId); glassId = null; moveGlass(r); } };

  new ResizeObserver(() => { if (model && Math.abs(treeEl.clientWidth - state.w) > 0.5) render({ quiet: true }); }).observe(treeEl);

  /* ---------- mensajes de la extensión ---------- */
  window.addEventListener('message', ({ data: msg }) => {
    switch (msg.type) {
      case 'loading':
        if (!model) { msgEl.hidden = false; msgEl.textContent = t('Analyzing {0}…', msg.rootName); }
        break;
      case 'empty':
        model = null; rowsEl.innerHTML = ''; svg.innerHTML = ''; detailEl.innerHTML = '';
        msgEl.hidden = false; msgEl.textContent = t('Open a folder to see its file map.');
        break;
      case 'graph': {
        const first = !model;
        model = buildModel(msg.data);
        for (const id of [...state.open]) { const n = model.nodes.get(id); if (!n || n.type !== 'dir') state.open.delete(id); }
        state.open.add('');
        if (first && !state.hadSaved && model.nodes.has('src')) state.open.add('src');
        if (state.sel && !model.nodes.has(state.sel)) state.sel = null;
        if (!model.nodes.has(state.focus)) state.focus = '';
        expanding.clear();
        state.listKey = null; // datos nuevos: se reconstruyen las filas (títulos, etiquetas)
        if (first) { state.prev = new Set(); render({ lit: true }); }
        else render({ lit: false });
        // Carpetas abiertas que aún no tienen contenido (p. ej. tras volver a analizar): se vuelven a pedir.
        for (const id of state.open) { const n = model.nodes.get(id); if (n && n.lazy) requestExpand(id); }
        if (pendingSelect) { const p = pendingSelect; if (model.nodes.has(p)) { pendingSelect = null; select(p); } else revealUnknown(p); }
        break;
      }
      case 'select':
        // Tras un clic en la vista, el editor puede informar un momento del archivo anterior: se ignora.
        // Con una apertura en curso o en espera, el aviso puede ser del archivo anterior: se ignora.
        const busy = inFlight || queuedOpen || awaitingOpen;
        const stale = msg.path !== userPick.id && (busy || Date.now() - userPick.t < 700);
        if (model && !stale) {
          if (model.nodes.has(msg.path)) { pendingSelect = null; if (multi.size > 1) setSingle(msg.path); select(msg.path); }
          else revealUnknown(msg.path);
        }
        break;
      case 'replay':
        if (model) { state.prev = new Set(); state.listKey = null; render({ lit: true }); }
        break;
      case 'collapseAll':
        if (model) { state.open = new Set(['']); render({ quiet: true }); }
        break;
      case 'opened':
        openSettled();
        if (awaitingOpen === msg.path) { awaitingOpen = null; clearTimeout(openFallback); scheduleRender(msg.path); }
        break;
      case 'beginEdit':
        startEdit(msg);
        break;
      case 'createAtFocus': {
        const n = model && (model.nodes.get(state.focus) || model.nodes.get(state.sel)) || (model && model.root);
        if (n) startEdit({ mode: msg.kind === 'folder' ? 'newFolder' : 'newFile', dir: n.type === 'dir' ? n.id : n.parent.id });
        break;
      }
      case 'selectAfter':
        // Tras crear, mover o cambiar el nombre: se selecciona en cuanto aparezca en el árbol.
        if (model && model.nodes.has(msg.path)) select(msg.path); else pendingSelect = msg.path;
        break;
      case 'decorations':
        setDecorations(msg);
        if (model) render({ quiet: true });
        break;
      case 'importGo': {
        const res = importWaits.get(msg.batch);
        if (res) { importWaits.delete(msg.batch); res(msg); }
        break;
      }
      case 'clipboard':
        cutSet = new Set(msg.cut ? msg.paths : []);
        if (model) render({ quiet: true });
        break;
      case 'iconTheme':
        setIconTheme(msg.data);
        if (model) { state.listKey = null; render({ quiet: true }); }
        break;
      case 'health':
        healthEl.hidden = !msg.slow || healthDismissed;
        break;
      case 'settings':
        state.animations = msg.settings.animations !== false;
        chosenNeon = msg.settings.neonColor || '';
        applyNeon(); // el CSS cambia los colores al instante
        document.body.classList.toggle('focus-mode', !!msg.settings.focusMode); // atenuado permanente (opcional)
        {
          const before = directLinks();
          fastOpen = !!msg.settings.fastOpen;
          rootUri = msg.settings.rootUri || null;
          // Si cambia el modo de apertura, se reconstruyen las filas (con o sin enlaces).
          if (model && before !== directLinks()) { state.listKey = null; render({ quiet: true }); }
        }
        syncAnimClass();
        break;
    }
  });

  /* ---------- color del neón ---------- */
  // Si el usuario no eligió uno: menta en temas oscuros y azul eléctrico en claros.
  let chosenNeon = '';
  const isLightTheme = () => document.body.classList.contains('vscode-light') || document.body.classList.contains('vscode-high-contrast-light');
  function applyNeon() {
    const v = chosenNeon || (isLightTheme() ? 'azul' : 'menta');
    if (document.body.dataset.neon !== v) document.body.dataset.neon = v;
  }
  // VS Code cambia las clases del body al cambiar de tema.
  new MutationObserver(() => { if (!chosenNeon) applyNeon(); }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  applyNeon();

  /* ---------- tema de iconos de VS Code ---------- */
  let iconTheme = null;
  const fontStyle = document.createElement('style');
  document.head.appendChild(fontStyle);
  function setIconTheme(data) {
    iconTheme = data;
    fontStyle.textContent = data ? data.fonts.map(f =>
      `@font-face{font-family:"nx-icon-${f.id}";src:url("${f.src}")${f.format ? ` format("${f.format}")` : ''};font-weight:${f.weight || 'normal'};font-style:${f.style || 'normal'};font-display:block}`).join('\n') : '';
  }
  const themeKind = () => document.body.classList.contains('vscode-high-contrast') || document.body.classList.contains('vscode-high-contrast-light') ? 'highContrast'
    : document.body.classList.contains('vscode-light') ? 'light' : 'dark';
  /** Busca primero en la variante del tema (claro / alto contraste) y luego en la base, como VS Code. */
  function lookup(key, sub) {
    const kind = themeKind();
    for (const a of [kind === 'light' ? iconTheme.light : kind === 'highContrast' ? iconTheme.highContrast : null, iconTheme.base]) {
      if (!a || a[key] == null) continue;
      if (sub === undefined) return a[key];
      const v = a[key][sub];
      if (v != null) return v;
    }
    return undefined;
  }
  function iconIdFor(n) {
    const name = n.name.toLowerCase();
    if (n.type === 'dir') {
      const open = state.open.has(n.id);
      if (n === model.root) return (open && (lookup('rootFolderNamesExpanded', name) || lookup('rootFolderExpanded'))) || lookup('rootFolderNames', name) || lookup('rootFolder') || (open ? lookup('folderExpanded') : null) || lookup('folder');
      return (open && (lookup('folderNamesExpanded', name) || lookup('folderNames', name) || lookup('folderExpanded'))) || lookup('folderNames', name) || lookup('folder');
    }
    const byName = lookup('fileNames', name); if (byName) return byName;
    const parts = name.split('.');
    for (let i = 1; i < parts.length; i++) { const id = lookup('fileExtensions', parts.slice(i).join('.')); if (id) return id; }
    let lang = iconTheme.langByName[name];
    for (let i = 1; !lang && i < parts.length; i++) lang = iconTheme.langByExt[parts.slice(i).join('.')];
    return (lang && lookup('languageIds', lang)) || lookup('file');
  }
  function iconHtml(n) {
    const def = iconTheme.defs[iconIdFor(n)];
    // Sin icono: las carpetas no dejan hueco (como Seti en el explorador nativo); los archivos sí, para alinear.
    if (!def) return n.type === 'dir' ? '' : '<span class="ficon"></span>';
    if (def.src) return `<span class="ficon"><img src="${esc(def.src)}" alt="" draggable="false"></span>`;
    const font = def.font || (iconTheme.fonts[0] && iconTheme.fonts[0].id);
    const size = def.size || (iconTheme.fonts.find(f => f.id === font) || {}).size;
    return `<span class="ficon" style="font-family:'nx-icon-${esc(font)}';${def.color ? `color:${esc(def.color)};` : ''}${size ? `font-size:${esc(size)};` : ''}">${esc(def.char)}</span>`;
  }
  // Si VS Code cambia entre tema claro y oscuro, algunos temas de iconos cambian de icono.
  let lastKind = themeKind();
  new MutationObserver(() => {
    const kind = themeKind();
    if (kind === lastKind) return; // la vista también cambia clases propias del body (p. ej. no-anim)
    lastKind = kind;
    if (model && iconTheme) { state.listKey = null; render({ quiet: true }); }
  }).observe(document.body, { attributes: true, attributeFilter: ['class'] });

  /* ---------- aviso de lentitud de VS Code ---------- */
  const healthEl = $('health');
  let healthDismissed = false;
  $('healthClose').addEventListener('click', () => {
    healthDismissed = true; healthEl.hidden = true;
    vscode.postMessage({ type: 'healthDismissed' });
  });

  /* ---------- colores de Git y errores (como el explorador nativo) ---------- */
  // Prioridad de lo que se muestra en el nombre: error > advertencia > conflicto > borrado > modificado > renombrado > añadido > sin seguimiento.
  const DECO_RANK = { e: 9, w: 8, C: 6, D: 5, M: 4, R: 3, A: 2, U: 1 };
  let decos = {}, dirDeco = new Map(), ignoredDirs = new Set(), decoColors = true, decoBadges = true;
  function setDecorations(msg) {
    decos = msg.decos || {};
    decoColors = msg.colors !== false; decoBadges = msg.badges !== false;
    dirDeco = new Map(); ignoredDirs = new Set();
    for (const [p, d] of Object.entries(decos)) {
      if (d.g === 'I') { ignoredDirs.add(p); continue; }
      const kind = d.e ? 'e' : d.w ? 'w' : d.g;
      if (!kind) continue;
      // Las carpetas heredan el estado más importante de lo que contienen.
      for (let i = p.lastIndexOf('/'); i > 0; i = p.lastIndexOf('/', i - 1)) {
        const dir = p.slice(0, i), prev = dirDeco.get(dir);
        if (!prev || DECO_RANK[kind] > DECO_RANK[prev]) dirDeco.set(dir, kind); else if (prev === kind) break;
      }
    }
  }
  function isIgnored(n) {
    for (let x = n; x && x.id; x = x.parent) if (ignoredDirs.has(x.id)) return true;
    return false;
  }
  const kindClass = k => k === 'e' ? 'p-err' : k === 'w' ? 'p-warn' : 'g-' + k;
  function decoClass(n) {
    if (!decoColors || n === model.root) return '';
    const d = decos[n.id];
    if (n.type === 'file' && d && (d.e || d.w || (d.g && d.g !== 'I'))) return kindClass(d.e ? 'e' : d.w ? 'w' : d.g) + (d.s && !d.e && !d.w ? ' staged' : '');
    if (n.type === 'dir' && dirDeco.has(n.id)) return kindClass(dirDeco.get(n.id));
    return isIgnored(n) ? 'g-I' : '';
  }
  function decoBadge(n) {
    if (!decoBadges || n === model.root) return '';
    const d = decos[n.id];
    if (n.type === 'dir') {
      const k = dirDeco.get(n.id);
      return k === 'e' || k === 'w' ? `<span class="deco dot ${kindClass(k)}" title="${k === 'e' ? t('Contains files with errors') : t('Contains files with warnings')}"></span>` : '';
    }
    if (!d) return '';
    let out = '';
    const probs = (d.e || 0) + (d.w || 0);
    if (probs) out += `<span class="deco ${d.e ? 'p-err' : 'p-warn'}" title="${d.e ? t('{0} error(s)', d.e) : ''}${d.e && d.w ? ', ' : ''}${d.w ? t('{0} warning(s)', d.w) : ''}">${probs > 9 ? '9+' : probs}</span>`;
    const GIT_TITLE = { M: t('Modified'), A: t('Added'), U: t('Untracked'), D: t('Deleted'), R: t('Renamed'), C: t('Conflict') };
    if (d.g && d.g !== 'I') out += `<span class="deco ${kindClass(d.g)}${d.s ? ' staged' : ''}" title="${GIT_TITLE[d.g]}${d.s ? ' ' + t('(staged)') : ''}">${d.g}</span>`;
    return out;
  }

  /* ---------- selección múltiple (Ctrl/Cmd+clic, Mayús+clic, Mayús+flechas, Ctrl+A) ---------- */
  let multi = new Set(), anchorId = null;
  function applyMulti() {
    const on = multi.size > 1;
    rowsEl.querySelectorAll('.row').forEach(r => r.classList.toggle('multi', on && multi.has(r.dataset.id)));
    // La extensión la necesita para el menú contextual (actuar sobre todos los seleccionados).
    vscode.postMessage({ type: 'selection', paths: on ? [...multi] : [] });
  }
  function setSingle(id) {
    const had = multi.size > 1;
    multi = new Set([id]); anchorId = id;
    if (had) applyMulti();
  }
  function toggleMulti(id) {
    if (multi.size === 0) { const base = state.sel != null ? state.sel : state.focus; if (base) multi.add(base); }
    if (multi.has(id) && multi.size > 1) multi.delete(id); else multi.add(id);
    anchorId = id; state.focus = id;
    applyMulti();
  }
  function rangeSelect(id, keepAnchor) {
    const ids = [...rowsEl.querySelectorAll('.row')].map(r => r.dataset.id);
    const from = anchorId != null && ids.includes(anchorId) ? anchorId : (state.sel != null ? state.sel : id);
    let a = ids.indexOf(from), b = ids.indexOf(id);
    if (a < 0) a = b;
    if (a > b) [a, b] = [b, a];
    multi = new Set(ids.slice(a, b + 1).filter(x => x !== ''));
    if (!keepAnchor && anchorId == null) anchorId = from;
    state.focus = id;
    applyMulti();
  }
  /** Elementos sobre los que actuar: la selección si la fila es parte de ella (sin hijos de carpetas ya incluidas). */
  function targetsFor(id) {
    if (!(multi.size > 1 && multi.has(id))) return [id];
    const all = [...multi];
    return all.filter(p => !all.some(q => q !== p && p.startsWith(q + '/')));
  }

  /* ---------- cortar: los elementos cortados se ven atenuados hasta pegar ---------- */
  let cutSet = new Set();

  /* ---------- escribir el nombre en la propia fila (cambiar nombre, nuevo archivo o carpeta) ---------- */
  let editing = null, deferredRender = false;
  function startEdit(req) {
    if (!model || editing) return;
    let row, input, original = '';
    if (req.mode === 'rename') {
      const n = model.nodes.get(req.path);
      if (!n || n === model.root) return;
      for (let p = n.parent; p; p = p.parent) state.open.add(p.id);
      state.listKey = null; render({ quiet: true });
      row = rowFor(n.id); if (!row) return;
      original = n.name;
      const nameEl = row.querySelector('.name');
      nameEl.innerHTML = '';
      input = document.createElement('input');
      input.value = original;
      nameEl.appendChild(input);
    } else {
      const dir = model.nodes.get(req.dir || '') || model.root;
      for (let p = dir; p; p = p.parent) state.open.add(p.id);
      if (dir.lazy) requestExpand(dir.id);
      state.listKey = null; render({ quiet: true });
      const dirRow = rowFor(dir.id);
      row = document.createElement('div');
      row.className = 'row editing ' + (req.mode === 'newFolder' ? 'dir' : 'file');
      row.style.paddingLeft = x0(dir.depth + 1) + 'px';
      row.innerHTML = `<span class="sock ${req.mode === 'newFolder' ? 'chev' : 'dot'}">${req.mode === 'newFolder' ? '<svg viewBox="0 0 10 10"><path d="M3.5 2 L7 5 L3.5 8"/></svg>' : ''}</span><span class="name"></span>`;
      input = document.createElement('input');
      input.placeholder = req.mode === 'newFolder' ? 'Nombre de la carpeta' : 'Nombre del archivo (p. ej. utils/fecha.ts)';
      row.querySelector('.name').appendChild(input);
      if (dirRow) dirRow.after(row); else rowsEl.prepend(row);
    }
    input.className = 'edit';
    input.spellcheck = false;
    input.setAttribute('aria-label', req.mode === 'rename' ? 'Nuevo nombre' : input.placeholder);
    editing = { ...req, row };
    row.classList.add('editing');
    input.focus();
    // Al cambiar nombre se selecciona solo el nombre, sin la extensión (como el nativo).
    const dot = original.lastIndexOf('.');
    if (req.mode === 'rename') input.setSelectionRange(0, dot > 0 ? dot : original.length);
    let done = false;
    const finish = commit => {
      if (done) return; done = true;
      const name = input.value.trim();
      const changed = commit && name && name !== original;
      editing = null;
      if (req.mode !== 'rename') row.remove();
      if (changed) vscode.postMessage({ type: 'commitEdit', mode: req.mode, path: req.path, dir: req.dir || '', name });
      state.listKey = null; deferredRender = false; render({ quiet: true });
      const back = rowFor(req.path || req.dir || '') || rowsEl.firstElementChild; if (back) back.focus({ preventScroll: true });
    };
    input.addEventListener('keydown', e => {
      e.stopPropagation(); // las flechas, Supr, etc. son para el texto, no para el árbol
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    });
    input.addEventListener('blur', () => finish(true)); // como el nativo: al salir del campo se confirma
    for (const ev of ['pointerdown', 'click', 'dblclick']) input.addEventListener(ev, e => e.stopPropagation());
  }

  /* ---------- arrastrar y soltar para mover archivos y carpetas ---------- */
  // Arrastre que viene del sistema operativo (archivos o carpetas), no del propio árbol.
  const isExternal = e => !dragSources && e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  const DND = 'application/x-neon-explorer';
  let dragSources = null, dropRow = null, hoverOpenTimer = 0, hoverOpenId = null;
  const clearDrop = () => { if (dropRow) dropRow.classList.remove('drop-target'); dropRow = null; clearTimeout(hoverOpenTimer); hoverOpenId = null; treeEl.classList.remove('drop-root'); };
  rowsEl.addEventListener('dragstart', e => {
    const r = e.target.closest('.row');
    const n = r && model && model.nodes.get(r.dataset.id);
    if (!n || n === model.root || editing) { e.preventDefault(); return; }
    dragSources = targetsFor(n.id);
    e.dataTransfer.effectAllowed = 'copyMove';
    e.dataTransfer.setData(DND, JSON.stringify(dragSources));
    e.dataTransfer.setData('text/plain', n.id);
    if (rootUri) e.dataTransfer.setData('text/uri-list', `${rootUri.scheme}://${rootUri.authority}${encodeURI(rootUri.path + '/' + n.id)}`);
    if (dragSources.length > 1) {
      // Varios elementos: una etiqueta con el número como imagen de arrastre
      const tag = document.createElement('div');
      tag.className = 'drag-tag'; tag.textContent = t('{0} items', dragSources.length);
      document.body.appendChild(tag);
      e.dataTransfer.setDragImage(tag, 10, 10);
      setTimeout(() => tag.remove(), 0);
      for (const id of dragSources) { const x = rowFor(id); if (x) x.classList.add('dragging'); }
    } else {
      e.dataTransfer.setDragImage(r, 12, 11); // la fila, no el enlace invisible
      r.classList.add('dragging');
    }
  });
  rowsEl.addEventListener('dragend', e => {
    rowsEl.querySelectorAll('.row.dragging').forEach(x => x.classList.remove('dragging'));
    dragSources = null; clearDrop();
  });
  function dropTargetFor(e) {
    const r = e.target.closest && e.target.closest('.row');
    const n = r && model.nodes.get(r.dataset.id);
    if (!n) return model.root; // zona vacía: raíz del proyecto
    return n.type === 'dir' ? n : n.parent;
  }
  const scrollEl = $('scroll');
  // Arrastre desde el sistema operativo (archivos o carpetas): se copian, como en el nativo.
  scrollEl.addEventListener('dragover', e => {
    if (!model) return;
    const external = isExternal(e);
    if (!external && (!dragSources || !e.dataTransfer.types.includes(DND))) return;
    const target = dropTargetFor(e);
    const invalid = !external && dragSources.some(s => target.id === s || target.id.startsWith(s + '/'));
    if (invalid) { e.dataTransfer.dropEffect = 'none'; clearDrop(); return; }
    e.preventDefault();
    e.dataTransfer.dropEffect = external ? 'copy' : 'move';
    const row = target === model.root ? null : rowFor(target.id);
    if (row !== dropRow) {
      clearDrop();
      dropRow = row;
      if (row) row.classList.add('drop-target'); else treeEl.classList.add('drop-root');
    }
    // Como el nativo: mantener el puntero sobre una carpeta cerrada la abre.
    if (target !== model.root && !state.open.has(target.id) && hoverOpenId !== target.id) {
      clearTimeout(hoverOpenTimer); hoverOpenId = target.id;
      hoverOpenTimer = setTimeout(() => { if (hoverOpenId === target.id) toggle(target.id, true); }, 700);
    }
  });
  scrollEl.addEventListener('dragleave', e => { if (!scrollEl.contains(e.relatedTarget)) clearDrop(); });
  scrollEl.addEventListener('drop', e => {
    if (!model) return;
    if (isExternal(e)) {
      e.preventDefault();
      const target = dropTargetFor(e);
      clearDrop();
      // Las entradas hay que tomarlas ya: el dataTransfer deja de ser válido al terminar el evento.
      const entries = [...e.dataTransfer.items].map(i => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
      const loose = entries.length ? [] : [...e.dataTransfer.files];
      void importDropped(entries, loose, target.id);
      return;
    }
    if (!e.dataTransfer.types.includes(DND)) return;
    e.preventDefault();
    let sources = dragSources;
    try { sources = JSON.parse(e.dataTransfer.getData(DND)); } catch { /* se usa dragSources */ }
    const target = dropTargetFor(e);
    clearDrop();
    if (sources && sources.length) vscode.postMessage({ type: 'move', sources, target: target.id });
  });

  /* ---------- arrastre desde el sistema: atenderlo desde que entra en la vista ----------
     VS Code mete en cada vista web un script que, al entrar un arrastre de archivos, desactiva
     la vista para quedarse él con el arrastre, salvo que la propia vista ya lo haya atendido
     (preventDefault) o que se pulse Mayús. Atendiéndolo aquí, en document, antes que ese script,
     la vista sigue recibiendo el arrastre y no hace falta Mayús. */
  const dropHint = document.createElement('div');
  dropHint.className = 'drop-hint'; dropHint.hidden = true;
  document.body.appendChild(dropHint);
  let osDragDepth = 0;
  const endOsDrag = () => { osDragDepth = 0; document.body.classList.remove('os-drag'); dropHint.hidden = true; clearDrop(); };
  document.addEventListener('dragenter', e => {
    if (!isExternal(e)) return;
    e.preventDefault();
    osDragDepth++;
    document.body.classList.add('os-drag'); // la vista se ilumina
  });
  document.addEventListener('dragover', e => {
    if (!isExternal(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    document.body.classList.add('os-drag');
    // Indicación de destino: la carpeta bajo el puntero (o la raíz fuera del árbol).
    const target = model && scrollEl.contains(e.target) ? dropTargetFor(e) : model && model.root;
    if (target) {
      const where = target === model.root ? model.root.name : target.id;
      const text = t('Drop to copy into {0}', where);
      if (dropHint.textContent !== text) dropHint.textContent = text;
      dropHint.hidden = false;
    }
  });
  document.addEventListener('dragleave', e => {
    if (!isExternal(e)) return;
    osDragDepth = Math.max(0, osDragDepth - 1);
    if (!osDragDepth || !e.relatedTarget) endOsDrag(); // salió de la vista
  });
  document.addEventListener('drop', e => {
    const external = isExternal(e);
    endOsDrag();
    if (!external || scrollEl.contains(e.target)) return; // sobre el árbol lo atiende su propio manejador
    // Fuera del árbol (panel de detalle…): se copia en la raíz, y nunca se deja al navegador abrir el archivo.
    e.preventDefault();
    if (!model) return;
    const entries = [...e.dataTransfer.items].map(i => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
    void importDropped(entries, entries.length ? [] : [...e.dataTransfer.files], '');
  });
  window.addEventListener('dragend', endOsDrag);

  /* ---------- traer archivos del sistema: se leen aquí y la extensión los escribe ---------- */
  let importSeq = 0;
  const importWaits = new Map();
  async function importDropped(entries, loose, targetId) {
    const files = [], dirs = [];
    let skipped = 0;
    const readEntries = reader => new Promise((res, rej) => reader.readEntries(res, rej));
    const fileOf = entry => new Promise((res, rej) => entry.file(res, rej));
    async function walk(entry, rel) {
      try {
        if (entry.isFile) files.push({ rel, file: await fileOf(entry) });
        else if (entry.isDirectory) {
          dirs.push(rel);
          const reader = entry.createReader();
          for (let batch = await readEntries(reader); batch.length; batch = await readEntries(reader)) {
            for (const ch of batch) await walk(ch, rel + '/' + ch.name);
          }
        }
      } catch { skipped++; }
    }
    for (const en of entries) await walk(en, en.name);
    for (const f of loose) files.push({ rel: f.name, file: f });
    if (!files.length && !dirs.length) return;

    const batch = ++importSeq;
    const top = [...new Set([...entries.map(en => en.name), ...loose.map(f => f.name)])];
    const size = files.reduce((a, f) => a + f.file.size, 0);
    const go = new Promise(res => importWaits.set(batch, res));
    vscode.postMessage({ type: 'importStart', batch, target: targetId, top, count: files.length, size });
    const answer = await go; // la extensión resuelve nombres repetidos (reemplazar / conservar ambos)
    if (!answer || answer.cancel) return;
    if (dirs.length) vscode.postMessage({ type: 'importDirs', batch, dirs }); // también las carpetas vacías
    for (const { rel, file } of files) {
      try { vscode.postMessage({ type: 'importFile', batch, rel, data: new Uint8Array(await file.arrayBuffer()) }); }
      catch { skipped++; }
    }
    vscode.postMessage({ type: 'importDone', batch, skipped });
  }

  /* ---------- clic derecho: la fila queda enfocada (el menú lo pone VS Code) ---------- */
  rowsEl.addEventListener('contextmenu', e => {
    const r = e.target.closest('.row'); if (!r || r.classList.contains('editing')) return;
    rowsEl.querySelectorAll('.row.ctx').forEach(x => x.classList.remove('ctx'));
    r.classList.add('ctx');
    state.focus = r.dataset.id;
    const off = () => { r.classList.remove('ctx'); window.removeEventListener('pointerdown', off, true); window.removeEventListener('focus', off); };
    setTimeout(() => { window.addEventListener('pointerdown', off, true); window.addEventListener('focus', off); }, 0);
  });

  /* ---------- alto del panel de detalle: se arrastra desde su borde superior ---------- */
  const sash = $('sash');
  function applyDetailHeight() {
    const h = !state.detailMin && state.detailH ? state.detailH : null;
    detailEl.style.height = h ? h + 'px' : '';
    detailEl.style.maxHeight = h ? 'none' : '';
  }
  const clampH = h => Math.round(Math.max(56, Math.min(window.innerHeight * 0.85, h)));
  sash.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    e.preventDefault();
    sash.setPointerCapture(e.pointerId);
    sash.classList.add('drag');
    if (state.detailMin) { state.detailMin = false; detailEl.classList.remove('min'); }
    const startY = e.clientY, startH = detailEl.getBoundingClientRect().height;
    const move = ev => { state.detailH = clampH(startH + (startY - ev.clientY)); applyDetailHeight(); };
    const up = () => {
      sash.classList.remove('drag');
      sash.removeEventListener('pointermove', move); sash.removeEventListener('pointerup', up); sash.removeEventListener('pointercancel', up);
      save();
    };
    sash.addEventListener('pointermove', move); sash.addEventListener('pointerup', up); sash.addEventListener('pointercancel', up);
  });
  sash.addEventListener('dblclick', () => { state.detailH = null; applyDetailHeight(); save(); }); // vuelve al alto automático
  sash.addEventListener('keydown', e => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    if (state.detailMin) { state.detailMin = false; detailEl.classList.remove('min'); }
    const cur = detailEl.getBoundingClientRect().height;
    state.detailH = clampH(cur + (e.key === 'ArrowUp' ? 16 : -16));
    applyDetailHeight(); save();
  });
  window.addEventListener('resize', () => { if (state.detailH) { state.detailH = clampH(state.detailH); applyDetailHeight(); } });
  applyDetailHeight();

  syncAnimClass();
  vscode.postMessage({ type: 'ready' });
})();
