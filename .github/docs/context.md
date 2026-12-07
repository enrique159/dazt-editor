# Contexto — dazt-editor (Tauri v2)

## Visión

Un editor de código de escritorio que se siente como un terminal
(oscuro, monoespaciado, minimalista, rápido) pero con la comodidad
de una interfaz gráfica real: ventanas, diálogos nativos de archivos
y atajos estándar.

## Objetivos

1. **Ligero.** Arranque rápido, bajo consumo, instalador por SO.
   Sin Electron: el render lo pone el webview del sistema y el
   frontend es TypeScript vainilla (sin frameworks).
2. **Multilenguaje.** Detección por extensión y resaltado con
   Monaco básicos (Rust, Python, JS/TS, Go, Markdown, TOML, JSON,
   YAML, etc.).
3. **Estética de terminal.** Ver [style-guide.md](style-guide.md).
   Si parece una web genérica o un IDE pesado, está mal.
4. **Multiplataforma.** macOS, Linux y Windows con el mismo código
   (`npm run tauri build`).

## Por qué Tauri + TypeScript

- Un instalador por SO con el webview del sistema: sin empaquetar
  Chromium, la app final ronda los ~11 MB (`.app` en macOS).
- Frontend vainilla: sin framework que mantener ni que pese.
- El PTY vive en Rust (`portable-pty`) y xterm.js solo pinta:
  terminal real con el mínimo JS posible.
- Monaco aporta el editor probado de VS Code sin su ecosistema.

## Decisiones registradas

| Fecha | Decisión | Motivo |
|---|---|---|
| 2026-12-04 | Migración de egui a Tauri v2 + TS/Vite | Terminal real (xterm+PTY) y editor completo sin reinventarlos |
| 2026-12-04 | Frontend vainilla (sin frameworks) | Menos peso y menos churn |
| 2026-12-04 | Monaco núcleo + básicos (sin workers de lenguaje) | Los workers no compilan al target de Tauri; el resaltado básico basta |
| 2026-12-04 | Build target `es2020` | esbuild no emite `safari13` para Monaco; es2020 corre en los webviews soportados |
| 2026-12-04 | Escritura atómica (temporal + rename) | No perder datos ante errores de escritura |

## Antialcance (no hacer sin issue de diseño)

LSP, autocompletado inteligente, búsqueda en archivo avanzada,
paleta de comandos, sistema de plugins, colaboración en tiempo
real. Detalle en [roadmap.md](roadmap.md).
