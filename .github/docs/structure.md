# Estructura — dazt-editor (Tauri v2)

```text
dazt-editor/
├── AGENTS.md                Instrucciones obligatorias para agentes
├── package.json             Frontend: deps TS + scripts dev/build
├── vite.config.ts           Dev 1420 + target es2020 (ver architecture.md)
├── tsconfig.json            TS estricto (tsc --noEmit en verde)
├── index.html               Layout: tabs, sidebar, editor, terminal, status
├── src/                     Frontend TypeScript + CSS (Vite, sin frameworks)
│   ├── main.ts              Arranque, acciones y cableado
│   ├── pestanas.ts          Barra de documentos abiertos
│   ├── estado.ts            Tipos Tab/Estado
│   ├── editor.ts            Monaco por pestaña + lenguaje por extensión
│   ├── gutter.ts            Marcas Git en el margen (comando diff_gutter)
│   ├── git.ts               Panel gráfico de estado y operaciones Git
│   ├── busqueda.ts          Panel de búsqueda en el proyecto
│   ├── abrir-rapido.ts      Selector de archivos del proyecto
│   ├── paleta.ts            Selector de acciones del editor
│   ├── lsp*.ts              Cliente LSP, proveedores y transporte
│   ├── extensiones.ts       Panel y permisos de extensiones locales
│   ├── explorador.ts        Árbol perezoso (comando listar_dir)
│   ├── menu-contextual.ts   Menú de clic derecho + pedir nombres
│   ├── ajustes.ts           Menú de ajustes de la barra de título
│   ├── iconos.ts            Temas de iconos: Material, VS Code, Dazt
│   ├── terminal.ts          xterm.js con pestañas + eventos del PTY
│   ├── temas.ts             Preferencia de tema y sincronización visual
│   ├── sesion.ts            Formato y validación de sesión
│   ├── respaldo.ts          Respaldo local de documentos y disposición
│   ├── vigilancia.ts        Detección de cambios externos
│   ├── monaco.d.ts          Tipos de los subpaths ESM de Monaco
│   └── estilos.css          Estética terminal
├── src-tauri/               Backend Rust (Tauri v2)
│   ├── Cargo.toml           Tauri, diálogo, PTY, regex y Wasmi
│   ├── tauri.conf.json      Ventana, bundle, frontendDist
│   ├── capabilities/        Permisos mínimos (diálogos abrir/guardar)
│   ├── icons/               Iconos generados (`npm run tauri icon`)
│   └── src/
│       ├── main.rs          Comandos + bootstrap
│       ├── menu.rs          Menú nativo, atajos y selección de tema
│       ├── git.rs           Operaciones Git mediante el ejecutable del sistema
│       ├── busqueda.rs      Búsqueda acotada en archivos del proyecto
│       ├── lsp.rs           Procesos LSP y transporte JSON-RPC
│       ├── extensiones.rs    Instalación local y permisos
│       ├── ext_runtime.rs   Runtime WebAssembly aislado
│       ├── archivos.rs      listar/leer/escribir + tests
│       └── pty.rs           Sesiones PTY por pestaña + eventos + tests
├── scripts/
│   └── copiar-iconos.mjs    Copia SVG + WASM a public/iconos (predev/prebuild)
├── public/
│   └── iconos/              Material + vscode-icons + manifiesto (generado)
├── tests/                   Pruebas de recuperación de sesión del frontend
├── dist/                    Salida de Vite (generado, no versionar)
└── .github/
    ├── docs/                Esta documentación
    └── workflows/
        └── ci.yml           build + test + clippy + tsc en 3 SO
```

## Dónde va cada cosa

| Quiero… | Va en… |
|---|---|
| Cambiar el layout o la estética | `index.html` + `src/estilos.css` |
| Cambiar el menú de ajustes | `src/ajustes.ts` + `index.html` + `src/estilos.css` |
| Añadir una acción o atajo | `src-tauri/src/menu.rs` + `src/main.ts` |
| Cambiar qué guarda un tab | `src/editor.ts` + `src-tauri/src/archivos.rs` |
| Tocar el árbol de carpetas | `src/explorador.ts` |
| Tocar la terminal | `src/terminal.ts` (vista) y `src-tauri/src/pty.rs` (proceso) |
| Cambiar temas visuales | `src/temas.ts` + variables en `src/estilos.css` |
| Cambiar iconos de archivo/carpeta | `src/iconos.ts` + `scripts/copiar-iconos.mjs` |
| Tocar el panel Git | `src/git.ts` + `src-tauri/src/git.rs` |
| Añadir un comando backend | `src-tauri/src/main.rs` + lógica en su módulo |
| Añadir un permiso Tauri | `src-tauri/capabilities/default.json` |

## Reglas de estructura

- Frontend vainilla: sin frameworks ni routers; un módulo por panel.
- Tests Rust junto al módulo (`#[cfg(test)]`); tipos TS verificados
  con `tsc --noEmit` (sin framework de tests en el MVP).
- Assets generados (`dist/`, `node_modules/`, `src-tauri/target/`)
  no se versionan (ver `.gitignore`).
