/**
 * Plain-language explanations for well-known folders and files.
 * Looked up by name (not by path) so they work in any project.
 * Each entry: [pattern, English, Spanish].
 */

type Entry = [RegExp, string, string];

const DIRS: Entry[] = [
  [/^src$/, 'Application source code. Almost everything you will edit lives here.', 'Código fuente de la aplicación. Aquí está casi todo lo que vas a editar.'],
  [/^(lib|libs)$/, 'Reusable code or internal libraries of the project.', 'Código reutilizable o librerías internas del proyecto.'],
  [/^(app)$/, 'Core of the application. In Next.js, every folder here is a route.', 'Núcleo de la aplicación. En Next.js, cada carpeta de aquí es una ruta.'],
  [/^(components?)$/, 'Reusable UI pieces that are combined to build the screens.', 'Piezas de interfaz reutilizables que se combinan para formar las pantallas.'],
  [/^(ui)$/, 'Basic design-system components (buttons, inputs, modals).', 'Componentes básicos del sistema de diseño (botones, campos, modales).'],
  [/^(pages|screens|views)$/, 'One full screen per file. Usually loaded by the router.', 'Una pantalla completa por archivo. Normalmente las carga el router.'],
  [/^(layouts?)$/, 'Structure shared by several pages: header, menu, footer.', 'Estructura común a varias páginas: cabecera, menú, pie.'],
  [/^(routes?|router|routing)$/, 'Defines what is shown or run for each URL.', 'Define qué se muestra o qué se ejecuta en cada URL.'],
  [/^(hooks|composables)$/, 'Reusable UI logic (React hooks or Vue composables).', 'Lógica reutilizable de la interfaz (hooks de React o composables de Vue).'],
  [/^(utils?|helpers?|common|shared)$/, 'Helper functions used across the project.', 'Funciones auxiliares que usan muchas partes del proyecto.'],
  [/^(services?|api|clients?)$/, 'Talks to servers, APIs or external services.', 'Comunicación con servidores, APIs o servicios externos.'],
  [/^(store|stores|state|context|redux|slices)$/, 'Global state shared by several parts of the app.', 'Estado global que comparten varias partes de la app.'],
  [/^(types|@types|interfaces|typings|models)$/, 'Type definitions and data models.', 'Definiciones de tipos y modelos de datos.'],
  [/^(controllers?)$/, 'Receive requests and decide what to respond.', 'Reciben las peticiones y deciden qué responder.'],
  [/^(middlewares?)$/, 'Code that runs between the request and the response (auth, logging…).', 'Código que se ejecuta entre la petición y la respuesta (autenticación, logs…).'],
  [/^(db|database|migrations|prisma|schema)$/, 'Database: schema, migrations or queries.', 'Base de datos: esquema, migraciones o consultas.'],
  [/^(styles?|css|scss|theme)$/, 'Stylesheets and visual themes.', 'Hojas de estilo y temas visuales.'],
  [/^(assets|images|img|icons|fonts|media)$/, 'Images, icons, fonts and other resources used by the code.', 'Imágenes, iconos, fuentes y otros recursos que usa el código.'],
  [/^(public|static)$/, 'Files served as-is, without going through the build.', 'Archivos que se sirven tal cual, sin pasar por el build.'],
  [/^(tests?|__tests__|spec|e2e|cypress)$/, 'Automated tests. Not part of the shipped app.', 'Pruebas automáticas. No forman parte de la app que se publica.'],
  [/^(__mocks__|mocks|fixtures)$/, 'Fake data and objects used by the tests.', 'Datos y objetos falsos que usan las pruebas.'],
  [/^(docs?|documentation)$/, 'Project documentation.', 'Documentación del proyecto.'],
  [/^(scripts|bin|tools)$/, 'Support scripts: build, deploy or maintenance tasks.', 'Scripts de apoyo: tareas de build, despliegue o mantenimiento.'],
  [/^(config|configs|settings)$/, 'Configuration for the app or its tools.', 'Configuración de la app o de sus herramientas.'],
  [/^(constants?)$/, 'Fixed values used in several places.', 'Valores fijos que se usan en varios sitios.'],
  [/^(i18n|locales?|lang|translations)$/, 'Texts translated into each language.', 'Textos traducidos a cada idioma.'],
  [/^(server|backend)$/, 'Code that runs on the server.', 'Código que se ejecuta en el servidor.'],
  [/^(client|frontend|web)$/, 'Code that runs in the browser.', 'Código que se ejecuta en el navegador.'],
  [/^(packages|apps)$/, 'Monorepo: each subfolder is an independent package or app.', 'Monorepo: cada subcarpeta es un paquete o una app independiente.'],
  [/^\.github$/, 'GitHub settings: automations (Actions), issue and PR templates.', 'Configuración de GitHub: automatizaciones (Actions), plantillas de issues y PRs.'],
  [/^workflows$/, 'GitHub Actions automations (tests, deploys) that run on every push or PR.', 'Automatizaciones de GitHub Actions (tests, despliegues) que se ejecutan en cada push o PR.'],
  [/^\.vscode$/, 'VS Code settings for this project: debugging, tasks and recommended extensions.', 'Ajustes de VS Code para este proyecto: depuración, tareas y extensiones recomendadas.'],
  [/^\.husky$/, 'Git hooks: checks that run before every commit or push.', 'Hooks de git: comprobaciones que se ejecutan antes de cada commit o push.'],
  [/^(media)$/, 'Media resources of the project.', 'Recursos multimedia del proyecto.'],
  [/^node_modules$/, 'Dependencies installed by npm. Not edited by hand: regenerated with npm install.', 'Dependencias instaladas por npm. No se editan: se regeneran con npm install.'],
  [/^(dist|out|build|storybook-static)$/, 'Build output, generated automatically. Not edited by hand.', 'Resultado del build, generado automáticamente. No se edita a mano.'],
  [/^coverage$/, 'Test coverage report, generated automatically.', 'Informe de cobertura de los tests, generado automáticamente.'],
  [/^\.(next|nuxt|svelte-kit|angular|turbo|cache|parcel-cache|expo|dart_tool)$/, 'Framework cache or internal build. Regenerated automatically.', 'Caché o build interno del framework. Se regenera solo.'],
  [/^\.git$/, 'Git history of the project. Not touched by hand.', 'Historial de git del proyecto. No se toca a mano.'],
  [/^(\.venv|venv)$/, 'Python virtual environment with the installed dependencies.', 'Entorno virtual de Python con las dependencias instaladas.'],
  [/^__pycache__$/, 'Compiled Python bytecode. Regenerated automatically.', 'Bytecode compilado de Python. Se regenera solo.'],
  [/^target$/, 'Build output (Rust, Java/Maven…). Generated automatically.', 'Resultado de compilación (Rust, Java/Maven…). Generado automáticamente.'],
  [/^vendor$/, 'Third-party dependencies copied into the project (PHP, Go…).', 'Dependencias de terceros copiadas en el proyecto (PHP, Go…).'],
  [/^obj$/, 'Intermediate .NET build files.', 'Archivos intermedios de compilación de .NET.'],
  [/^Pods$/, 'iOS dependencies installed by CocoaPods.', 'Dependencias de iOS instaladas por CocoaPods.'],
  [/^\.gradle$/, 'Gradle cache.', 'Caché de Gradle.'],
  [/^\.idea$/, 'JetBrains IDE settings.', 'Ajustes de los IDE de JetBrains.'],
  [/^\.yarn$/, 'Yarn cache and binaries.', 'Caché y binarios de Yarn.'],
];

const FILES: Entry[] = [
  [/^package\.json$/, 'Project manifest: name, dependencies and scripts (npm run …). Read by npm; no code file imports it.', 'Ficha del proyecto: nombre, dependencias y scripts (npm run …). La lee npm; ningún archivo de código la importa.'],
  [/^(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?)$/, 'Exact versions of every installed dependency. Generated automatically: not edited by hand.', 'Versiones exactas de todas las dependencias instaladas. Se genera solo: no se edita a mano.'],
  [/^tsconfig(\..+)?\.json$/, 'TypeScript compiler rules and path aliases. Used by the editor and the build.', 'Reglas del compilador de TypeScript y alias de rutas. La usan el editor y el build.'],
  [/^jsconfig\.json$/, 'Helps the editor understand the project\'s JavaScript (paths and aliases).', 'Ayuda al editor a entender el JavaScript del proyecto (rutas y alias).'],
  [/^vite\.config\./, 'Vite configuration: dev server and build.', 'Configuración de Vite: servidor de desarrollo y build.'],
  [/^webpack\.config\./, 'webpack configuration: how the code is bundled.', 'Configuración de webpack: cómo se empaqueta el código.'],
  [/^next\.config\./, 'Next.js configuration.', 'Configuración de Next.js.'],
  [/^nuxt\.config\./, 'Nuxt configuration.', 'Configuración de Nuxt.'],
  [/^(tailwind|postcss)\.config\./, 'Style configuration (Tailwind / PostCSS).', 'Configuración de los estilos (Tailwind / PostCSS).'],
  [/^(jest|vitest|playwright|cypress)\.config\./, 'Automated test configuration.', 'Configuración de las pruebas automáticas.'],
  [/^(babel\.config\.|\.babelrc)/, 'Babel configuration: how modern JavaScript is transpiled.', 'Configuración de Babel: cómo se traduce el JavaScript moderno.'],
  [/^(\.eslintrc.*|eslint\.config\.)/, 'Style rules and common mistakes checked by ESLint.', 'Reglas de estilo y errores comunes que revisa ESLint.'],
  [/^(\.prettierrc.*|prettier\.config\.)/, 'Automatic code formatting (Prettier).', 'Formato automático del código (Prettier).'],
  [/^\.editorconfig$/, 'Basic formatting settings (tabs, spaces) respected by most editors.', 'Ajustes de formato básicos (tabs, espacios) que respetan casi todos los editores.'],
  [/^\.gitignore$/, 'Files and folders git should not store (dependencies, builds, secrets).', 'Archivos y carpetas que git no debe guardar (dependencias, builds, secretos).'],
  [/^\.gitattributes$/, 'Git rules per file type (line endings, binaries).', 'Reglas de git para tipos de archivo (finales de línea, binarios).'],
  [/^\.env\.(example|sample|template)$/, 'Environment variables template. Copy it as .env and fill it in.', 'Plantilla de variables de entorno. Cópiala como .env y rellénala.'],
  [/^\.env(\..+)?$/, 'Environment variables and possibly secrets. Should not be committed.', 'Variables de entorno y posibles secretos. No debería subirse al repositorio.'],
  [/^\.npmrc$/, 'npm configuration for this project.', 'Configuración de npm para este proyecto.'],
  [/^\.nvmrc$/, 'Node.js version the project expects.', 'Versión de Node.js que espera el proyecto.'],
  [/^\.vscodeignore$/, 'Files left out when packaging the VS Code extension.', 'Archivos que no se incluyen al empaquetar la extensión de VS Code.'],
  [/^readme(\..+)?$/i, 'Project overview and how to get it running. A good first file to read.', 'Presentación del proyecto e instrucciones para arrancarlo. Buen primer archivo para leer.'],
  [/^(license|licence)(\..+)?$/i, 'License: what you can do with this code.', 'Licencia: qué se puede hacer con este código.'],
  [/^changelog(\..+)?$/i, 'History of changes per version.', 'Historial de cambios por versión.'],
  [/^contributing(\..+)?$/i, 'Guide for anyone who wants to contribute.', 'Guía para quien quiera contribuir al proyecto.'],
  [/^dockerfile$/i, 'Recipe to build the app\'s Docker image.', 'Receta para construir la imagen de Docker de la app.'],
  [/^(docker-)?compose\.ya?ml$|^docker-compose\./, 'Starts several containers together (app, database…).', 'Levanta varios contenedores juntos (app, base de datos…).'],
  [/^makefile$/i, 'Command shortcuts: make build, make test…', 'Atajos de comandos: make build, make test…'],
  [/^requirements(-.+)?\.txt$/, 'Python dependencies installed by pip.', 'Dependencias de Python que instala pip.'],
  [/^pyproject\.toml$/, 'Python project manifest: dependencies and tools.', 'Ficha del proyecto de Python: dependencias y herramientas.'],
  [/^index\.html?$/, 'Base HTML page. The browser loads it first and the code starts from here.', 'Página HTML base. El navegador la carga primero y desde aquí arranca el código.'],
  [/^launch\.json$/, 'VS Code debug configurations (what runs when you press F5).', 'Configuraciones de depuración de VS Code (lo que se ejecuta al pulsar F5).'],
  [/^tasks\.json$/, 'VS Code tasks, such as compiling before debugging.', 'Tareas de VS Code, como compilar antes de depurar.'],
  [/^settings\.json$/, 'VS Code settings for this project.', 'Ajustes de VS Code para este proyecto.'],
  [/^extensions\.json$/, 'VS Code extensions recommended for this project.', 'Extensiones de VS Code recomendadas para trabajar en este proyecto.'],
  [/\.d\.ts$/, 'Only declares TypeScript types. Produces no code when compiled.', 'Solo declara tipos de TypeScript. No genera código al compilar.'],
];

const pick = (e: Entry | undefined, lang: string) => e && (lang.startsWith('es') ? e[2] : e[1]);

export function describeDir(name: string, lang = 'en'): string | undefined {
  const n = name.toLowerCase();
  return pick(DIRS.find(([re]) => re.test(n)), lang);
}

export function describeFile(name: string, lang = 'en'): string | undefined {
  return pick(FILES.find(([re]) => re.test(name) || re.test(name.toLowerCase())), lang);
}
