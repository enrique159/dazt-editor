# Arquitectura — dazt-editor (Tauri v2)

## Panorama

```text
                    +------------------+
                    |   frontend (TS)  |  Vite + TS vainilla, sin frameworks
                    |  src/*.ts + css  |
                    +--------+---------+
                             |  IPC: invoke (TS→Rust) + eventos (Rust→TS)
                    +--------v---------+
                    |  src-tauri (Rust)|  comandos + PTY + Tauri v2
                    +------------------+
```

- El frontend es presentacional: Monaco (editor), xterm.js (terminal)
  y DOM para pestañas, árbol y barras. Los modelos Monaco y la sesión local
  conservan el contenido abierto y sus cambios sin guardar.
- El backend es la fuente de verdad del disco y del proceso del shell:
  cada comando es una función pura testeable (`archivos.rs`,
  `pty.rs`) con un envoltorio fino `#[tauri::command]`.
- La terminal es real: `portable-pty` + hilo lector que conserva
  restos UTF-8 entre lecturas; el frontend solo pinta (xterm.js).

## Frontend (`src/`)

| Módulo | Responsabilidad |
|---|---|
| `main.ts` | Arranque, estado (`Estado`), pestañas y acciones del menú |
| `estado.ts` | Tipos `Tab`/`Estado`, títulos con `●` si hay cambios |
| `pestanas.ts` | Barra de documentos y selección de pestañas |
| `editor.ts` | Monaco: modelos compartidos por documento, dos vistas independientes y lenguaje por extensión |
| `explorador.ts` | Árbol perezoso vía `listar_dir`; clic → `abrirRuta` |
| `terminal.ts` | xterm.js + FitAddon; `pty_iniciar/escribir/redimensionar/reiniciar`; eventos `pty-salida/fin/titulo` |
| `temas.ts` | Preferencia local, tema del sistema y sincronización con Monaco, terminal y menú |
| `sesion.ts`, `respaldo.ts` | Formato y respaldo local de documentos y disposición |
| `vigilancia.ts` | Detección de cambios externos en la pestaña activa |
| `busqueda.ts` | Panel de búsqueda en archivos guardados |
| `abrir-rapido.ts`, `paleta.ts` | Selectores de archivos y acciones con navegación por teclado |
| `git.ts` | Panel de cambios, diferencias, commits, ramas y operaciones remotas |
| `lsp*.ts` | Sesiones optativas de lenguaje y proveedores de Monaco |
| `extensiones.ts` | Instalación, permisos y ejecución explícita de extensiones locales |
| `estilos.css` | Paleta y layout (ver `style-guide.md`) |

- Monaco se importa por subpaths (`editor.api` + `basic-languages`)
  con `editor.worker` propio: los workers de lenguaje no compilan al
  target de Tauri y no se necesitan (resaltado básico sí incluido).
- Build target `es2020`: esbuild no sabe emitir `safari13` para la
  sintaxis de Monaco; es2020 corre en todos los webviews de Tauri.
- Foco de la terminal por clic: dentro van las teclas al PTY;
  fuera, los atajos del editor. La rueda sobre la terminal mueve el
  scrollback (vía `pty_redimensionar` + offsets de xterm).

## Backend (`src-tauri/`)

| Módulo | Responsabilidad |
|---|---|
| `main.rs` | Bootstrap Tauri, plugin de diálogos, `invoke_handler`, estado `pty::Estado` |
| `menu.rs` | Menús y atajos nativos, opciones de tema y estado seleccionado |
| `git.rs` | Invoca Git sin shell, analiza estado y ejecuta operaciones en la raíz del repositorio |
| `busqueda.rs` | Busca expresiones regulares en archivos UTF-8 con límites de tamaño y resultados |
| `lsp.rs` | Procesos elegidos por el usuario y transporte JSON-RPC limitado por tamaño |
| `extensiones.rs`, `ext_runtime.rs` | Instalación local y ejecución aislada de módulos WebAssembly |
| `archivos.rs` | `listar` (dirs primero + alfabético), `leer` (UTF-8), `escribir` (atómica vía temporal+rename) |
| `pty.rs` | `Sesion::abrir` (pure, por canal), `Estado` (emite `pty-salida/fin`), `escribir`, `redimensionar` |

- IPC: comandos `listar_dir`, `leer_archivo`, `leer_archivo_opcional`, `escribir_archivo`,
  `pty_iniciar/escribir/redimensionar/reiniciar` y `actualizar_tema_menu`;
  errores `String`. Los eventos `menu-accion` conectan el menú nativo con
  las acciones del frontend.
- Permisos mínimos en `capabilities/default.json`: diálogos de abrir, guardar
  y confirmar, y cierre explícito de la ventana tras revisar cambios. El disco
  se toca solo desde comandos propios.
- Sin `unwrap()`/`panic!` en rutas de usuario; el PTY muerto emite
  `pty-fin` y el panel ofrece reiniciar.
- La búsqueda utiliza `regex` (ya dependencia transitiva de la aplicación) para
  expresiones regulares y coincidencia Unicode. En repositorios, consulta
  `git ls-files` sin shell para respetar exclusiones; fuera de Git usa recorrido
  propio, excluye carpetas de compilación frecuentes y avisa de la diferencia.
  No necesita distribuir el ejecutable `ripgrep`. En macOS arm64, el binario
  release sin firma pasó de 12 385 456 a 14 178 640 bytes al añadir esta
  implementación y `regex` (1 793 184 bytes en conjunto; no es una medición
  aislada de la biblioteca). Se descartó depender de `ripgrep` instalado.
- Las operaciones Git usan argumentos explícitos y se ejecutan fuera del hilo de
  la interfaz. Requieren Git instalado y usan sus credenciales configuradas;
  `pull` solo permite avance rápido y los errores se muestran en la barra de estado.

- Las extensiones usan Wasmi 0.46 (MIT/Apache-2.0, Rust mínimo 1.83):
  intérprete sin WASI, con límite de memoria, combustible y límites estrictos
  de validación. Se desactivó la característica WAT para no incluir un parser
  textual. Se descartó un runtime con compilación nativa por peso y un proceso
  externo por el alcance adicional de permisos. El tamaño se mide en el build
  release sin firma de macOS arm64 pasó de 14 444 208 a 16 594 752 bytes al
  añadir Wasmi y la implementación de extensiones (2 150 544 bytes en conjunto,
  no solo la biblioteca). Los límites no abarcan todas las asignaciones internas.

## Flujo de datos

1. Frontend invoca (`leer_archivo`, `pty_escribir`, …) o escucha
   (`pty-salida` → `term.write`).
2. Rust ejecuta y responde o emite; nunca bloquea la UI (hilo lector).
3. Monaco guarda un modelo por documento y lo comparte entre vistas; cada vista
   conserva su selección y desplazamiento. `tab.guardado` marca `dirty` (●).
4. El frontend respalda la sesión en almacenamiento local; al guardar comprueba
   el contenido en disco y pide confirmación si cambió. El backend vuelve a
   verificar el contenido antes de sustituirlo. La pestaña activa se
   verifica periódicamente para ofrecer recargar o conservar cambios externos.
