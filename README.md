# dazt-editor

Editor de código de escritorio con estética de terminal, construido con [Tauri v2](https://tauri.app/): backend en Rust y frontend en TypeScript + Vite, sin frameworks.

![estado](https://img.shields.io/badge/estado-v0.2_Tauri-green)
![tauri](https://img.shields.io/badge/tauri-v2-blue)

## Qué es

Un editor multilenguaje que se siente como un terminal (oscuro, monoespaciado, minimalista) con editor Monaco, explorador de carpetas y terminal real (xterm.js + PTY). Un instalador por sistema operativo.

## Requisitos

- Rust stable (1.85+). Instalar con [rustup](https://rustup.rs).
- Node.js 22.6+ (22 LTS recomendado). Instalar con [nvm](https://github.com/nvm-sh/nvm) o el instalador oficial.
- Git instalado para usar el panel de control de versiones.
- Linux: dependencias del webview WebKitGTK: `libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev`.

## Uso

```bash
npm install
npm run tauri dev    # desarrollo (Vite + ventana Tauri)
npm run tauri build  # instalador release (.dmg/.deb/.msi según el SO)
```

Comandos del [Makefile](Makefile): `make dev`, `make build`, `make test`, `make clippy`, `make fmt`.

## Atajos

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
| `Ctrl/Cmd+Shift+G` | Abrir el panel de Git |
| `Ctrl/Cmd+Shift+F` | Buscar en el proyecto |

La terminal usa el foco por clic: clic dentro para escribir en ella, clic fuera para devolver los atajos al editor.

El editor respalda localmente la sesión, incluidas las modificaciones sin
guardar. Al cerrar una pestaña o salir pregunta qué hacer con los cambios;
también avisa cuando el archivo activo cambia en disco. El respaldo ocupa
almacenamiento local y puede contener el texto de tus documentos.

El panel **Buscar** busca texto o expresiones regulares en los archivos guardados.
En repositorios Git respeta las reglas de exclusión de Git; fuera de ellos
omite `.git`, `node_modules`, `target` y `dist`. Ignora binarios y archivos
mayores de 2 MiB; limita la búsqueda a 50 000 archivos y 1 000 coincidencias.
Los cambios aún no guardados no aparecen en los resultados.

El panel Git muestra cambios, diferencias, commits, ramas e historial; también
ofrece pull de avance rápido y push usando la configuración de Git existente.
Permite preparar o retirar archivos y fragmentos de diferencias de texto.

Desde el menú **Ver** se puede dividir el editor a un lado o abajo. Las dos
vistas pueden mostrar documentos distintos o compartir el mismo; la disposición
se incluye en el respaldo local de la sesión.

Los servidores de lenguaje son optativos: en **Ver → Servidores de lenguaje**
puedes conectar un ejecutable de confianza para JavaScript/TypeScript, Python o
Rust. La primera integración ofrece diagnósticos, ayuda al pasar el cursor y
sugerencias e ir a definición (`F12`) cuando el servidor las admite; no instala herramientas. Los
servidores se desconectan al cerrar o cambiar de carpeta.

El panel **Ver → Extensiones locales** instala módulos WebAssembly de forma
explícita y deshabilitada, con permisos y límites de recursos. El formato y las
limitaciones de la API están en [extensiones.md](.github/docs/extensiones.md).

## Lenguajes (Monaco básicos)

Rust, Python, JavaScript/TypeScript, Go, Markdown, TOML, JSON, YAML, HTML, CSS, Bash, C/C++, Java, Ruby, PHP, Swift, Kotlin, SQL, XML. Lo demás se muestra como texto plano.

## Docs para trabajar en el proyecto

- [AGENTS.md](AGENTS.md): instrucciones obligatorias para agentes.
- [.github/](.github/): contexto, arquitectura, estructura, reglas, flujo de trabajo, guía de estilo y roadmap.
