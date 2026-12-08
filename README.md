<h3 align="center"><img width="128" alt="dazt-editor: editor de código de escritorio con estética de terminal" src="src-tauri/icons/icon.png"></h3>

<h3 align="center">El editor que se siente como un terminal.</h3>

<p align="center">
    <a href="#para-empezar"><strong>« EMPEZAR »</strong></a>
    <br />
    <br />
    <a href="#para-empezar">Instalación</a>
    ·
    <a href="#atajos">Atajos</a>
    ·
    <a href=".github/docs/">Documentación</a>
    ·
    <a href="https://github.com/enrique159/dazt-editor/issues">Issues</a>
</p>

<h3 align="center"><img width="800" style="border-radius:5px;" alt="dazt-editor con el explorador de carpetas, el editor y la barra de estado" src=".github/assets/example.png"></h3>

<br/>

## dazt-editor

dazt-editor es un editor de código de escritorio, abierto y ligero, con estética de terminal: fondo oscuro, tipografía monoespaciada y acentos verdes. Por debajo es una app real construida con [Tauri v2](https://tauri.app/): backend en Rust y frontend en TypeScript + Vite, sin frameworks.

### Para programar

Todo lo necesario para el día a día bajo un mismo techo: pestañas con indicador de cambios sin guardar, editor [Monaco](https://microsoft.github.io/monaco-editor/) con resaltado para más de 20 lenguajes, explorador con estados Git (ignorado atenuado, nuevo en verde, modificado en amarillo), margen con las líneas añadidas, modificadas y eliminadas, menú de clic derecho (renombrar, duplicar, copiar ruta, revelar en el sistema…), búsqueda en archivo y en proyecto, apertura rápida (`Ctrl/Cmd+P`), paleta de comandos, vista dividida, terminal real (xterm.js + PTY) y panel Git con stage por archivo y por fragmento.

### Para trastear

dazt-editor se amplía sin complicarse: LSP optativo conectando tu propio ejecutable (diagnósticos, hover, ir a definición), extensiones locales en WebAssembly con permisos y límites de recursos, y cuatro temas visuales. El frontend es presentacional y el backend es la fuente de verdad del disco y del shell, comunicados por IPC tipado. Detalle en [architecture.md](.github/docs/architecture.md).

<br/>

## Para empezar

### Requisitos

- **Rust stable (1.85+)** ([rustup](https://rustup.rs)) y **Node.js 22+**.
- **Git** para usar el panel de versiones.
- **Linux:** `libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev`.

### Desarrollo local

```bash
git clone https://github.com/enrique159/dazt-editor.git
cd dazt-editor
npm install
npm run tauri dev    # Vite + ventana Tauri
```

### Compilar el instalador

```bash
npm run tauri build   # .dmg / .deb / .msi según el sistema
```

Atajos del [Makefile](Makefile): `make dev`, `make build`, `make test`, `make clippy`, `make fmt`, `make clean` y `make ci` (la puerta de cada PR: formato, linter, tests y build en macOS, Linux y Windows).

<br/>

## Atajos

| Atajo | Acción |
|---|---|
| `Ctrl/Cmd+N` | Nuevo archivo |
| `Ctrl/Cmd+O` | Abrir archivo |
| `Ctrl/Cmd+P` | Abrir rápidamente un archivo del proyecto |
| `Ctrl/Cmd+Shift+P` | Paleta de comandos |
| `Ctrl/Cmd+Shift+O` | Abrir carpeta |
| `Ctrl/Cmd+S` | Guardar |
| `Ctrl/Cmd+W` | Cerrar pestaña |
| `Ctrl/Cmd+F` | Buscar en el archivo |
| `Ctrl/Cmd+Shift+F` | Buscar en el proyecto |
| `Ctrl/Cmd+Shift+G` | Abrir el panel de Git |

<br/>

## Soporte

- ¿Un bug o una idea? [Abre una issue](https://github.com/enrique159/dazt-editor/issues/new).
- Documentación del proyecto en [.github/docs/](.github/docs/) y reglas para agentes en [AGENTS.md](AGENTS.md).

<br/>

## Licencia

[MIT](LICENSE): haz lo que quieras con el código, solo conserva el aviso.
