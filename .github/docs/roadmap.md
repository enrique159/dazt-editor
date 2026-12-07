# Roadmap — dazt-editor (Tauri v2)

## v0.2 — Refactor Tauri (esta iteración)

- [x] Andamiaje Tauri v2 + TypeScript/Vite vainilla
- [x] Pestañas: nuevo, abrir, guardar, guardar-como, cerrar
- [x] Detección de lenguaje por extensión + resaltado (Monaco básicos)
- [x] Abrir carpeta y árbol de archivos lateral
- [x] Terminal real (xterm.js + PTY con `portable-pty`)
- [x] Barra de estado, atajos `Ctrl/Cmd+N/O/S/W`, diálogos nativos
- [x] Docs: `AGENTS.md` + `.github/docs/` + CI multiplataforma
- [x] Iconos y bundle release (`.dmg`/`.deb`/`.msi`)

## v0.3 — Editor usable

- [x] Búsqueda y reemplazo en archivo con resaltado de coincidencias
- [x] Detección de cambios externos de la pestaña activa (recargar / conservar)
- [x] Protección de cambios sin guardar al cerrar pestañas o salir
- [x] Respaldo local de sesión y recuperación de documentos abiertos
- [x] Búsqueda en archivos guardados del proyecto con expresiones regulares
- [ ] Reemplazo en proyecto con vista previa
- [x] Apertura rápida de archivos del proyecto (`Ctrl/Cmd+P`)
- [x] Paleta de acciones y comandos
- [ ] Tests de integración del flujo abrir → editar → guardar
- [ ] Medición de rendimiento: arranque y memoria en CI

## v2 — Futuro (requiere issue de diseño antes de implementar)

- [x] Base LSP optativa: diagnósticos, ayuda, autocompletado e ir a definición
- [ ] LSP: referencias, renombrado, formato y gestor de herramientas
- [ ] Multi-cursor y manejo de indentación por lenguaje
- [ ] Temas adicionales manteniendo estética terminal
- [x] Base de extensiones WebAssembly locales con permisos explícitos
- [ ] API de extensiones: temas declarativos y más capacidades

Nada de v2 entra sin issue de diseño aprobada.
