# Reglas — dazt-editor (Tauri v2)

## Código

1. `cargo fmt` es ley en Rust. No se discute formato en revisión.
2. Cero warnings: `cargo clippy --all-targets -- -D warnings` y
   `tsc --noEmit` en verde, en ambos lados del IPC.
3. Inglés para identificadores; español para comentarios y docs.
4. Nada de `unwrap()`/`panic!` en rutas provocables por el usuario
   (abrir, guardar, archivos binarios, rutas inválidas, PTY muerto).
   `expect()` solo en invariantes internas imposibles, con mensaje.
5. Funciones pequeñas, un propósito. Archivos de ~400 líneas como
   máximo; si crece, partir y actualizar `architecture.md`.
6. Errores visibles: toda operación fallida deja mensaje en la barra
   de estado, nunca silencio. En el backend: `Result<T, String>`.

## Dependencias

- Cada dependencia nueva debe justificarse en el PR:
  qué aporta, peso aproximado, alternativa descartada.
- Prohibido sin aprobación: frameworks frontend, telemetría,
  runtimes embebidos, crates con `unsafe` no auditado.
- Preferir piezas maduras y mantenidas (`tauri`, `portable-pty`,
  `monaco-editor`, `xterm.js`).

## Rendimiento (objetivo ligero)

- El PTY nunca bloquea la UI: hilo lector + eventos, bombear una
  vez por frame (lado xterm: `term.write` asíncrono).
- Evitar trabajo pesado en comandos Tauri; la lista de directorios
  se pagina en el frontend (carga perezosa por expansión).
- Referencia: instalador macOS ~11 MB (`.app`), arranque < 1 s.

## Revisión (checklist del revisor)

- [ ] `tsc --noEmit`, `vite build`, `cargo fmt --check`, clippy,
  tests y `tauri build` en verde.
- [ ] Sin dependencias injustificadas ni `unsafe` nuevo.
- [ ] Estética terminal respetada (ver `style-guide.md`).
- [ ] Multiplataforma: nada específico de un SO sin fallback.
- [ ] Docs actualizadas si cambió arquitectura, estructura o reglas.
