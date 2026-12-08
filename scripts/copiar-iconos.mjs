/** Copia los SVG de iconos y el WASM de mapeo a `public/iconos/`.
 *
 * Se ejecuta con `predev`/`prebuild`: los iconos quedan fuera del
 * control de versiones y entran en `dist/` con el resto de estáticos.
 * Así se sirve la cobertura completa (Material: ~1260 iconos,
 * vscode-icons: ~1010) sin importar miles de ficheros en el bundle JS.
 */
import { cpSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
const destino = join(raiz, "public", "iconos");
const modulos = join(raiz, "node_modules");

rmSync(destino, { recursive: true, force: true });
mkdirSync(join(destino, "material"), { recursive: true });
mkdirSync(join(destino, "vscode-icons"), { recursive: true });

cpSync(join(modulos, "material-icon-theme", "icons"), join(destino, "material"), { recursive: true });
cpSync(
  join(modulos, "material-icon-theme", "dist", "material-icons.json"),
  join(destino, "material", "material-icons.json"),
);
cpSync(join(modulos, "@crabnebula", "file-icons", "icons"), join(destino, "vscode-icons"), {
  recursive: true,
});

const distCrab = join(modulos, "@crabnebula", "file-icons", "dist");
const wasm = readdirSync(distCrab).find((f) => f.endsWith(".wasm"));
if (!wasm) throw new Error("no se encontró el .wasm de @crabnebula/file-icons");
cpSync(join(distCrab, wasm), join(destino, "vscode-icons", "file-icons.wasm"));

console.log(`iconos copiados en ${destino}`);
