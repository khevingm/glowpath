# Glowpath: Neon File Explorer

[![Version](https://img.shields.io/visual-studio-marketplace/v/khevingm.glowpath-explorer?color=06ffa5&labelColor=0b0f1a)](https://marketplace.visualstudio.com/items?itemName=khevingm.glowpath-explorer)
[![Installs](https://img.shields.io/visual-studio-marketplace/i/khevingm.glowpath-explorer?color=06ffa5&labelColor=0b0f1a)](https://marketplace.visualstudio.com/items?itemName=khevingm.glowpath-explorer)
[![Rating](https://img.shields.io/visual-studio-marketplace/r/khevingm.glowpath-explorer?color=06ffa5&labelColor=0b0f1a)](https://marketplace.visualstudio.com/items?itemName=khevingm.glowpath-explorer&ssr=false#review-details)
[![Ko-fi](https://img.shields.io/badge/Ko--fi-support-ff5e5b?logo=kofi&logoColor=white&labelColor=0b0f1a)](https://ko-fi.com/khevinmarcelo)

**English** · [Español](#español)

An animated file explorer for VS Code that shows **where every file lives and how it connects**. Select a file and a neon path lights up from the project root down to it, while the files it imports and the files that use it are highlighted.

![Glowpath in VS Code: a glowing path from the project root to Dashboard.tsx, with its imports highlighted and the detail panel below](images/hero.png)

## See it in action

![Folders open in a cascade, the path lights up and the related files change color when you pick another file](images/demo.gif)

## Features

- **Glowing path:** the route from the project root to the selected file lights up, with light beads flowing down the pipes.
- **Import relations:** files the selected one imports (*Uses*) and files that import it (*Used by*) are highlighted with their own colors and listed in the detail panel, along with what each file is for.
- **Everything the native explorer does:** native right-click menu, drag and drop to move, rename and create files inline, multi-select, cut / copy / paste, copy path, compare, open with, reveal in the OS, open in terminal.
- **Git and problem colors:** modified, untracked, added, conflicts and ignored files, plus error and warning counts — using your theme's colors.
- **Your icon theme:** Seti, Material Icon Theme, vscode-icons or any other.
- **Nine neon tones** to choose from in the detail panel.
- **Fast:** analysis runs on a separate thread, files open as fast as in the native explorer, and the tree is cached per project.

### Nine neon tones

![The same project in five neon tones: mint, fuchsia, blue, violet and lime](images/tones.png)

### Light themes too

![Glowpath with VS Code's Light Modern theme](images/hero-light.png)

## Getting started

Click the **Glowpath** icon in the Activity Bar.

- **Click** a file to open it; **double-click** or **Enter** to keep it open.
- **Ctrl/Cmd+click** and **Shift+click** to select several items.
- **F2** rename · **Delete** delete · **Ctrl/Cmd+C / X / V** copy, cut and paste.
- Drag the top edge of the detail panel to resize it.
- To copy files from your OS, drag them in while holding **Shift**, or use **Copy files here…** from the context menu.

## Supported languages

JavaScript and TypeScript (including `tsconfig` / `jsconfig` path aliases, `references` and `extends`), CSS, SCSS and Less, HTML, Vue, Svelte and Python.

## Settings

| Setting | Description |
|---|---|
| `glowpath.neonColor` | Neon tone (also selectable in the detail panel). |
| `glowpath.focusMode` | Dims files unrelated to the selected one. |
| `glowpath.lazyFolders` | Heavy folders (`node_modules`, `dist`…): shown, loaded on demand, not analyzed. |
| `glowpath.maxFiles` | Files read when opening the project (10,000 by default). |
| `glowpath.followActiveEditor` | Selects the file open in the editor. |
| `glowpath.animations` | Turns animations on or off. |
| `glowpath.fastOpen` | Opens files directly from the VS Code UI, like the native explorer. |

Nothing is hidden: just like the native explorer, only paths in `files.exclude` are left out.

## Support

Glowpath is free. If it helps you, you can support its development on **[Ko-fi](https://ko-fi.com/khevinmarcelo)** ☕

## Known limitations

- With several workspace folders open, only the first one is shown.
- Files loaded by a framework by convention (such as Next.js pages) may appear as *orphan*.
- The interface is currently in Spanish.

---

## Español

Explorador de archivos animado para VS Code que muestra **dónde vive cada archivo y con qué se conecta**. Al seleccionar un archivo, un camino de neón se ilumina desde la raíz del proyecto hasta él, y se destacan los archivos que importa y los que lo usan.

![Las carpetas se abren en cascada, el camino se ilumina y los archivos relacionados cambian de color al elegir otro archivo](images/demo.gif)

### Funciones

- **Camino iluminado:** la ruta desde la raíz hasta el archivo seleccionado se enciende, con bolitas de luz que bajan por las tuberías.
- **Relaciones de imports:** los archivos que importa (*Usa*) y los que lo importan (*Lo usan*) se destacan con su propio color y aparecen en el panel de detalle, junto con para qué sirve cada archivo.
- **Todo lo del explorador nativo:** menú contextual nativo, arrastrar y soltar para mover, cambiar nombre y crear archivos en la propia fila, selección múltiple, cortar / copiar / pegar, copiar ruta, comparar, abrir con, mostrar en el sistema, abrir en terminal.
- **Colores de Git y errores:** modificado, sin seguimiento, añadido, conflictos e ignorados, más el número de errores y advertencias, con los colores de tu tema.
- **Tu tema de iconos:** Seti, Material Icon Theme, vscode-icons o cualquier otro.
- **Nueve tonos de neón** para elegir desde el panel de detalle.
- **Rápido:** el análisis corre en un hilo aparte, los archivos se abren tan rápido como en el explorador nativo y el árbol se guarda en caché por proyecto.

### Uso

Haz clic en el icono **Glowpath** de la barra de actividad.

- **Clic** en un archivo para abrirlo; **doble clic** o **Intro** para dejarlo abierto.
- **Ctrl/Cmd+clic** y **Mayús+clic** para seleccionar varios elementos.
- **F2** cambiar nombre · **Supr** eliminar · **Ctrl/Cmd+C / X / V** copiar, cortar y pegar.
- Arrastra el borde superior del panel de detalle para cambiar su alto.
- Para copiar archivos desde el sistema, arrástralos manteniendo **Mayús**, o usa **Copiar archivos aquí…** en el menú contextual.

### Apoyo

Glowpath es gratuito. Si te resulta útil, puedes apoyar su desarrollo en **[Ko-fi](https://ko-fi.com/khevinmarcelo)** ☕
