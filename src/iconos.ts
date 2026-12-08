/** Temas de iconos de archivo y carpeta para el explorador.
 *
 * Tres temas seleccionables por el usuario (se guarda en localStorage):
 * - `material`: Material Icon Theme, cobertura completa por manifiesto.
 * - `vscode`: vscode-icons vía @crabnebula/file-icons (WASM), cobertura completa.
 * - `dazt`: símbolos de trazo integrados, sin coste.
 *
 * Los SVG y el manifiesto se sirven desde `iconos/` (ver
 * `scripts/copiar-iconos.mjs`); si algo falla al cargar, cada icono
 * cae al símbolo `dazt` correspondiente. Nunca se lanza.
 */

export type TemaIconos = "material" | "vscode" | "dazt";

export const TEMAS_ICONOS: ReadonlyArray<{ id: TemaIconos; etiqueta: string }> = [
  { id: "material", etiqueta: "Material" },
  { id: "vscode", etiqueta: "VS Code" },
  { id: "dazt", etiqueta: "Dazt" },
];

export interface ManifiestoMaterial {
  iconDefinitions: Record<string, { iconPath: string }>;
  file?: string;
  folder?: string;
  folderExpanded?: string;
  fileExtensions?: Record<string, string>;
  fileNames?: Record<string, string>;
  folderNames?: Record<string, string>;
  folderNamesExpanded?: Record<string, string>;
  light?: {
    fileExtensions?: Record<string, string>;
    fileNames?: Record<string, string>;
    folderNames?: Record<string, string>;
    folderNamesExpanded?: Record<string, string>;
  };
}

interface ExportacionesWasm {
  memory: WebAssembly.Memory;
  _get_icon_for_file: (resultado: number, ruta: number, longitud: number) => void;
  _get_icon_for_folder: (resultado: number, ruta: number, longitud: number) => void;
}

const clave = "dazt-iconos";
const base = "iconos";
let tema: TemaIconos = "material";
let manifiesto: ManifiestoMaterial | null = null;
let wasm: ExportacionesWasm | null = null;

export function esTemaIconos(valor: string): valor is TemaIconos {
  return valor === "material" || valor === "vscode" || valor === "dazt";
}

/** Lee la preferencia guardada sin lanzar si el almacenamiento falla. */
export function leerTemaGuardado(): TemaIconos {
  try {
    const guardado = localStorage.getItem(clave);
    if (guardado && esTemaIconos(guardado)) return guardado;
  } catch {
    /* almacenamiento no disponible: tema por defecto */
  }
  return "material";
}

export function temaIconosActual(): TemaIconos {
  return tema;
}

/** Fija el tema y lo persiste. No necesita que los iconos estén cargados. */
export function fijarTemaIconos(id: TemaIconos, alError: (mensaje: string) => void): void {
  tema = id;
  try {
    localStorage.setItem(clave, id);
  } catch {
    alError("error: no se pudo guardar el tema de iconos");
  }
}

/** Último segmento de una ruta (`/` o `\` como separador). */
export function baseRuta(ruta: string): string {
  return ruta.split(/[\\/]/).filter((parte) => parte.length > 0).pop() ?? ruta;
}

/** Extensión en minúsculas sin el punto; cadena vacía si no hay. */
export function extensionDe(nombre: string): string {
  const punto = nombre.lastIndexOf(".");
  if (punto <= 0) return "";
  return nombre.slice(punto + 1).toLowerCase();
}

function temaClaro(): boolean {
  if (typeof document === "undefined") return false;
  const actual = document.documentElement.dataset.tema;
  return actual === "papel" || actual === "nieve";
}

/** Resuelve un nombre de definición del manifiesto a su fichero SVG. */
function ficheroDe(m: ManifiestoMaterial, definicion: string | undefined): string | null {
  if (!definicion) return null;
  const ruta = m.iconDefinitions[definicion]?.iconPath;
  if (!ruta) return null;
  const fichero = ruta.split("/").pop();
  return fichero ? `${base}/material/${fichero}` : null;
}

/** Resolver puro del tema Material: definición → URL o `null`. */
export function resolverMaterial(
  m: ManifiestoMaterial,
  nombre: string,
  esDir: boolean,
  abierto: boolean,
  claro: boolean,
): string | null {
  const minusculas = nombre.toLowerCase();
  if (esDir) {
    const definicion = abierto
      ? (m.folderNamesExpanded?.[minusculas] ?? m.folderExpanded)
      : (m.folderNames?.[minusculas] ?? m.folder);
    const variante = claro
      ? abierto
        ? m.light?.folderNamesExpanded?.[minusculas]
        : m.light?.folderNames?.[minusculas]
      : undefined;
    return ficheroDe(m, variante ?? definicion);
  }
  const definicion =
    m.fileNames?.[minusculas] ?? m.fileExtensions?.[extensionDe(nombre)] ?? m.file;
  const variante = claro ? (m.light?.fileNames?.[minusculas] ?? m.light?.fileExtensions?.[extensionDe(nombre)]) : undefined;
  return ficheroDe(m, variante ?? definicion);
}

function consultarWasm(ruta: string, esDir: boolean): number | null {
  if (!wasm) return null;
  const bytes = new TextEncoder().encode(ruta);
  if (bytes.length === 0 || bytes.length > 1008) return null;
  const vista = new Uint8Array(wasm.memory.buffer, 0, 1024);
  vista.set(bytes, 0);
  const resultado = (bytes.length | 15) + 1;
  if (esDir) wasm._get_icon_for_folder(resultado, 0, bytes.length);
  else wasm._get_icon_for_file(resultado, 0, bytes.length);
  const etiqueta = new Int32Array(wasm.memory.buffer)[resultado / 4];
  if (etiqueta === 0) return null;
  const valor = new BigInt64Array(wasm.memory.buffer)[resultado / 8 + 1];
  return Number(BigInt.asUintN(64, valor));
}

/** URL del icono para una entrada, o símbolo `#i-…` como repliegue. */
export function iconoPara(nombre: string, ruta: string, esDir: boolean, abierto: boolean): string {
  const repliegue = esDir ? "#i-folder" : "#i-file";
  if (tema === "dazt") return repliegue;
  if (tema === "material") {
    if (!manifiesto) return repliegue;
    return resolverMaterial(manifiesto, nombre, esDir, abierto, temaClaro()) ?? repliegue;
  }
  const id = consultarWasm(ruta, esDir);
  return id === null ? repliegue : `${base}/vscode-icons/${id}.svg`;
}

/** Carga manifiesto y WASM en segundo plano; los fallos dejan el repliegue. */
export async function iniciarIconos(alError: (mensaje: string) => void): Promise<void> {
  tema = leerTemaGuardado();
  try {
    const respuesta = await fetch(`${base}/material/material-icons.json`);
    if (!respuesta.ok) throw new Error(`HTTP ${respuesta.status}`);
    const datos = (await respuesta.json()) as unknown as ManifiestoMaterial;
    if (!datos || typeof datos.iconDefinitions !== "object") throw new Error("manifiesto inválido");
    manifiesto = datos;
  } catch (error) {
    alError(`iconos Material no disponibles: ${error}`);
  }
  try {
    const respuesta = await fetch(`${base}/vscode-icons/file-icons.wasm`);
    if (!respuesta.ok) throw new Error(`HTTP ${respuesta.status}`);
    const { instance } = await WebAssembly.instantiate(await respuesta.arrayBuffer());
    const exportaciones = instance.exports as unknown as ExportacionesWasm;
    if (!(exportaciones.memory instanceof WebAssembly.Memory)) throw new Error("WASM inválido");
    wasm = exportaciones;
  } catch (error) {
    alError(`iconos VS Code no disponibles: ${error}`);
  }
}
