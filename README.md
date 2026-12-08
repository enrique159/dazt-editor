# dazt-editor

Editor de código de escritorio con estética de terminal, construido con [Tauri v2](https://tauri.app/): backend en Rust y frontend en TypeScript + Vite, sin frameworks.

![estado](https://img.shields.io/badge/estado-v0.2_Tauri-green)
![tauri](https://img.shields.io/badge/tauri-v2-blue)
![licencia](https://img.shields.io/badge/licencia-MIT-green)
![plataformas](https://img.shields.io/badge/SO-macOS_%7C_Linux_%7C_Windows-blue)

Un editor multilenguaje que se siente como un terminal (oscuro, monoespaciado, minimalista) pero es una app de escritorio real: editor Monaco, explorador de carpetas, terminal real (xterm.js + PTY) y un instalador por sistema operativo.

## Características

- **Pestañas:** nuevo, abrir, guardar, guardar-como, cerrar, con indicador `●` de cambios sin guardar.
- **Editor Monaco** con resaltado por extensión: Rust, Python, JS/TS, Go, Markdown, TOML, JSON, YAML, HTML, CSS, Bash, C/C++, Java, Ruby, PHP, Swift, Kotlin, SQL, XML. Lo demás se muestra como texto plano.
- **Explorador lateral** de la carpeta abierta (árbol perezoso vía `listar_dir`).
- **Terminal real** (xterm.js + PTY con `portable-pty`): shell de verdad, no emulación por tuberías, con pestañas y reinicio si el proceso muere.
- **Búsqueda en archivo** (con reemplazo) y **búsqueda en proyecto** con expresiones regulares. En repos Git respeta `git ls-files`; fuera de Git omite `.git`, `node_modules`, `target` y `dist`. Ignora binarios y archivos de más de 2 MiB (límite: 50 000 archivos, 1 000 coincidencias).
- **Panel Git:** cambios, diffs, commits, ramas, historial, pull fast-forward y push, stage/unstage por archivo y por fragmento.
- **Apertura rápida** de archivos (`Ctrl/Cmd+P`) y **paleta de comandos** (`Ctrl/Cmd+Shift+P`).
- **Vista dividida** del editor (al lado o abajo) desde el menú Ver; las dos vistas pueden compartir documento o mostrar distintos.
- **LSP optativo:** en Ver → Servidores de lenguaje puedes conectar un ejecutable de confianza (JS/TS, Python o Rust) para diagnósticos, hover, sugerencias e ir a definición (`F12`). No instala nada; se desconecta al cerrar o cambiar de carpeta.
- **Extensiones locales WebAssembly:** instalación explícita y deshabilitada por defecto, con permisos y límites de recursos (ver [extensiones.md](.github/docs/extensiones.md)).
- **Sesión persistente:** respaldo local de documentos abiertos, cambios sin guardar y disposición de vistas. Al cerrar pestañas o salir pregunta qué hacer; avisa si el archivo cambió en disco.
- **Temas:** Bosque, Medianoche, Papel, Nieve + seguir el tema del sistema. Estética terminal: fondo oscuro, acentos verde/cian, bordes mínimos, sin gradientes (ver [style-guide.md](.github/docs/style-guide.md)).
- **Menú nativo** (archivo, temas, terminal) y **diálogos nativos** de abrir/guardar.

Fuera de alcance por ahora (ver [roadmap.md](.github/docs/roadmap.md)): LSP completo, autocompletado inteligente propio, búsqueda con reemplazo en proyecto, paleta avanzada, plugins remotos y colaboración en tiempo real. Nada de eso entra sin una issue de diseño aprobada.

## Stack

| Decisión | Elección | Motivo |
|---|---|---|
| App desktop | `tauri` v2 | Binario por SO con webview del sistema, IPC tipado, plugins de diálogos |
| Frontend | TypeScript + Vite, vainilla | Sin frameworks: menos peso, menos churn |
| Editor | `monaco-editor` (núcleo + básicos) | El editor de VS Code sin su peso |
| Terminal | `xterm.js` + PTY (`portable-pty`) | Terminal real, no emulación por tuberías |
| Diálogos | `@tauri-apps/plugin-dialog` | Nativos sin toolkit pesado |

Arquitectura en una línea: el frontend es presentacional (Monaco, xterm.js, DOM) y el backend es la fuente de verdad del disco y del shell. Se comunican por IPC tipado (`invoke` TS→Rust, eventos `pty-salida`/`pty-fin`/`pty-titulo` Rust→TS). Detalle en [architecture.md](.github/docs/architecture.md).

## Requisitos

- **Rust stable (1.85+).** Instalar con [rustup](https://rustup.rs).
- **Node.js 22.6+** (22 LTS recomendado). Instalar con [nvm](https://github.com/nvm-sh/nvm) o el instalador oficial.
- **Git** instalado para usar el panel de control de versiones.
- **Linux:** dependencias del webview WebKitGTK:
  `libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev`.

## Instalación y compilación

```bash
git clone https://github.com/<tu-usuario>/dazt-editor.git
cd dazt-editor
npm install

npm run tauri dev    # desarrollo (Vite + ventana Tauri)
npm run tauri build  # instalador release (.dmg/.deb/.msi según el SO)
```

Atajos del [Makefile](Makefile) (recomendados):

```bash
make dev    # = npm run tauri dev
make build  # = npm run tauri build
make test   # tests del frontend + backend sin empaquetar
make clippy # linter estricto del backend
make fmt    # formatea el backend con rustfmt
make clean  # borra dist/ y src-tauri/target/
make ci     # puerta de PR: fmt-check + clippy + test + build
```

Equivalente manual del `make ci`:

```bash
npm install
npm run build            # tsc --noEmit + vite build
cargo fmt --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml
npm run tauri build
```

El CI ([ci.yml](.github/workflows/ci.yml)) corre build + test + clippy + `tsc` en Ubuntu, macOS y Windows.

## Uso

### Atajos

| Atajo | Acción |
|---|---|
| `Ctrl/Cmd+N` | Nuevo archivo |
| `Ctrl/Cmd+O` | Abrir archivo |
| `Ctrl/Cmd+P` | Abrir rápidamente un archivo del proyecto |
| `Ctrl/Cmd+Shift+P` | Paleta de comandos |
| `Ctrl/Cmd+Shift+O` | Abrir carpeta |
| `Ctrl/Cmd+S` | Guardar |
| `Ctrl/Cmd+Shift+S` | Guardar como |
| `Ctrl/Cmd+W` | Cerrar pestaña |
| `Ctrl/Cmd+F` | Buscar en el archivo |
| `Ctrl/Cmd+Alt+F` | Buscar y reemplazar en el archivo |
| `Ctrl/Cmd+Shift+F` | Buscar en el proyecto |
| `Ctrl/Cmd+Shift+G` | Abrir el panel de Git |
| `F12` | Ir a definición (con LSP conectado) |

La terminal usa el foco por clic: clic dentro para escribir en ella, clic fuera para devolver los atajos al editor.

### Notas de comportamiento

- Los cambios sin guardar se respaldan en almacenamiento local, incluido el texto de los documentos.
- Al cerrar una pestaña o salir, pregunta qué hacer con los cambios; también avisa cuando el archivo activo cambia en disco.
- La búsqueda del panel **Buscar** opera sobre archivos guardados, no sobre cambios sin guardar.
- Los servidores de lenguaje y las extensiones WASM son siempre optativos y explícitos.

## Estructura

```text
src/                  Frontend TypeScript + CSS (Vite, sin frameworks)
  main.ts             Arranque, pestañas, atajos, cableado
  editor.ts           Monaco: modelos por pestaña, lenguaje por extensión
  explorador.ts       Árbol de la carpeta (comando listar_dir)
  terminal.ts         xterm.js contra el PTY del backend
  estilos.css         Estética terminal
src-tauri/            Backend Rust (Tauri v2)
  src/main.rs         Comandos Tauri + bootstrap
  src/archivos.rs     listar/leer/escribir en disco + tests
  src/pty.rs          Sesión PTY + eventos + tests
  tauri.conf.json     Ventana, bundle, frontendDist
  capabilities/       Permisos mínimos (diálogos abrir/guardar)
```

Tabla completa de módulos y reglas en [structure.md](.github/docs/structure.md).

## Cómo trabajar en el proyecto

- Rama por cambio: `feat/<nombre>`, `fix/<nombre>`, `docs/<nombre>`, `chore/<nombre>`. Rama base: `main`.
- Commits en imperativo, cortos, en un idioma consistente dentro del PR (ej. `feat: terminal xterm con PTY`, `fix: guardar-como sin ruta`).
- Antes de abrir PR: `make ci` en verde (`tsc`, `vite build`, `cargo fmt --check`, `cargo clippy -- -D warnings`, `cargo test`, `tauri build`).
- Si añades una dependencia, justifica en el PR qué aporta, cuánto pesa y qué alternativa se descartó. Prohibido añadir frameworks frontend, telemetría o assets pesados sin aprobación.
- Si cambias arquitectura, estructura o reglas, actualiza el documento correspondiente en `.github/docs/` **en el mismo PR**.
- Convenciones: TypeScript estricto (`noUnusedLocals`/`noUnusedParameters`); Rust con `rustfmt`, identificadores en inglés y comentarios en español; comandos IPC en `snake_case` (`listar_dir`, `pty_escribir`) con errores `Result<T, String>` legibles; eventos backend→frontend con prefijo `pty-`.
- Sin `unwrap()`/`panic!` en rutas que el usuario pueda provocar (abrir/guardar archivos, binarios, rutas inválidas, PTY muerto): los errores van a la barra de estado, nunca en silencio. Debe compilar en macOS, Linux y Windows (`npm run tauri build`).
- Flujo completo en [workflow.md](.github/docs/workflow.md), reglas de agente en [AGENTS.md](AGENTS.md).

## Documentación

- [AGENTS.md](AGENTS.md): instrucciones obligatorias para agentes.
- [.github/docs/](.github/docs/): arquitectura, estructura, reglas, flujo de trabajo, guía de estilo y roadmap.

## Licencia

MIT — ver [LICENSE](LICENSE).
