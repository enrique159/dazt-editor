# Flujo de trabajo — dazt-editor (Tauri v2)

## Ramas

| Prefijo | Uso |
|---|---|
| `feat/<nombre>` | Funcionalidad nueva |
| `fix/<nombre>` | Corrección de bug |
| `docs/<nombre>` | Solo documentación |
| `chore/<nombre>` | Mantenimiento, CI, deps |

Rama base: `main`. Ramas cortas, un cambio por rama.

## Commits

- Imperativo, corto, en un idioma consistente por PR.
- Ejemplos: `feat: terminal xterm con PTY`, `fix: guardar-como sin ruta`,
  `docs: actualizar roadmap`.

## Antes de abrir PR

```bash
make ci   # = tsc + vite build + fmt + clippy + tests + tauri build
```

Equivalente manual:

```bash
npm install
npm run build            # tsc --noEmit + vite build
cargo fmt --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml
npm run tauri build
```

## Pull requests

- Describir qué cambia, por qué, y cómo se probó.
- Si añade dependencia: justificar peso y alternativa descartada.
- Si cambia arquitectura/estructura/reglas: actualizar el doc
  correspondiente **en el mismo PR**.
- CI en verde (build + test + clippy + tsc en Ubuntu, macOS y
  Windows) antes de pedir revisión.

## Issues

- Bug: pasos, esperado, real, SO.
- Feature: si está fuera del alcance de v0.2 (ver `roadmap.md`),
  explicar por qué merece una issue de diseño primero.
