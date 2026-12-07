# AGENTS.md — dazt-editor

Instrucciones obligatorias para cualquier agente (IA o humano asistido por IA) que trabaje en este repositorio. Si algo aquí contradice una petición puntual, este archivo manda salvo que el dueño del proyecto lo diga lo contrario por escrito.

## 1. Qué es dazt-editor

Editor de código de escritorio con estética de terminal, construido con **Tauri v2**: backend en **Rust** y frontend en **TypeScript + Vite** (sin frameworks). El render lo pone el webview del sistema; la edición, Monaco; la terminal, xterm.js contra un PTY real del backend.

| Decisión | Elección | Motivo |
|---|---|---|
| App desktop | `tauri` v2 | Binario por SO con webview del sistema, IPC tipado, plugins de diálogos |
| Frontend | TypeScript + Vite, vainilla | Sin frameworks: menos peso, menos churn |
| Editor | `monaco-editor` (núcleo + básicos) | El editor de VS Code sin su peso: resaltado por extensión |
| Terminal | `xterm.js` + PTY (`portable-pty`) | Terminal real, no emulación por tuberías |
| Diálogos | `@tauri-apps/plugin-dialog` | Nativos sin toolkit pesado |

## 2. Reglas no negociables

1. **Ligero ante todo.** Cada dependencia nueva debe justificarse en el PR: qué aporta, cuánto pesa y qué alternativa se descartó. Prohibido añadir frameworks frontend, telemetría o assets pesados sin aprobación.
2. **Nada de TUI.** La estética es de terminal; la implementación es GUI real.
3. **Estética terminal.** Fuente monoespaciada, fondo oscuro, acentos verdes/cian, bordes mínimos, sin gradientes ni decoración innecesaria. Ver `.github/docs/style-guide.md`.
4. **Multiplataforma.** Debe compilar en macOS, Linux y Windows con `npm run tauri build`. Nada de código específico de SO sin `#[cfg(...)]` en Rust o detección en TS, con fallback.
5. **Sin `unwrap()`/`panic!`** en rutas que el usuario pueda provocar (abrir/guardar archivos, binarios, rutas inválidas, PTY muerto). Errores visibles en la barra de estado, nunca silencio.
6. **No romper el build.** Toda PR deja en verde: `tsc --noEmit`, `vite build`, `cargo fmt --check`, `cargo clippy -- -D warnings`, `cargo test` y `tauri build`.

## 3. Cómo trabajar (resumen)

Flujo completo en `.github/docs/workflow.md`. En corto:

- Rama por cambio: `feat/<nombre>`, `fix/<nombre>`, `docs/<nombre>`, `chore/<nombre>`.
- Commits en imperativo, cortos, en español o inglés (consistente dentro del PR).
- Antes de abrir PR: `npm install`, `npm run build`, `cargo fmt`, `cargo clippy -- -D warnings`, `cargo test` (ver Makefile).
- Cambios de arquitectura, dependencias o estructura de carpetas requieren actualizar la doc correspondiente en `.github/docs/` **en el mismo PR**.

## 4. Estructura (resumen)

Detalle en `.github/docs/structure.md`.

```
src/                  Frontend TypeScript + CSS (Vite)
  main.ts             Arranque, pestañas, atajos, cableado
  editor.ts           Monaco: modelos por pestaña, lenguaje por extensión
  explorador.ts       Árbol de la carpeta (comandos `listar_dir`)
  terminal.ts         xterm.js contra el PTY del backend
  estilos.css         Estética terminal
src-tauri/            Backend Rust (Tauri v2)
  src/main.rs         Comandos Tauri + bootstrap
  src/archivos.rs     listar/leer/escribir en disco + tests
  src/pty.rs          Sesión PTY única + eventos + tests
  tauri.conf.json     Ventana, bundle, frontendDist
  capabilities/       Permisos (mínimos: diálogos abrir/guardar)
```

No crear módulos sin necesidad real. Si un archivo supera ~400 líneas, partirlo con criterio y actualizar `structure.md`.

## 5. Convenciones de código

- Frontend: TypeScript estricto (`tsc --noEmit` en verde); `noUnusedLocals`/`noUnusedParameters` activos: nada de código muerto.
- Backend: `rustfmt` manda; inglés para identificadores; comentarios y docs en español.
- IPC: comandos en `snake_case` (`listar_dir`, `pty_escribir`); errores como `Result<T, String>` con mensajes legibles.
- Eventos backend→frontend con prefijo `pty-` (`pty-salida`, `pty-fin`, `pty-titulo`).
- Atajos estándar: `Ctrl/Cmd+N/O/S/W`; `Ctrl/Cmd+Shift+O` abrir carpeta.

## 6. Alcance

**Dentro:** pestañas, abrir/guardar/guardar-como, carpeta + árbol lateral, resaltado multilenguaje (Monaco básicos), barra de estado, terminal real (xterm.js + PTY), diálogos nativos.

**Fuera (por ahora):** LSP, autocompletado inteligente, búsqueda en archivo, paleta de comandos, plugins, colaboración. Están en `.github/docs/roadmap.md`; no implementarlos sin abrir antes una issue de diseño.

## 7. Documentación viva

Igual que antes (ver `.github/docs/`): si tu cambio invalida un documento, actualízalo. Documentación desactualizada se considera bug.
