/** Editor Monaco: un modelo por pestaña, resaltado por extensión. */

import * as monaco from "monaco-editor/editor/editor.api";
// Solo el núcleo + resaltado básico (sin workers de lenguaje: no compilan
// al target de Tauri y no los necesitamos para el MVP).
import "monaco-editor/basic-languages/monaco.contribution";
import "monaco-editor/editor/contrib/find/browser/findController";
import "monaco-editor/editor/contrib/hover/browser/hoverContribution";
import "monaco-editor/editor/contrib/suggest/browser/suggestController";
import "../node_modules/monaco-editor/esm/vs/base/browser/ui/codicons/codicon/codicon.css";
import editorWorker from "monaco-editor/editor/editor.worker?worker";
import { tabActual, type Estado } from "./estado";

self.MonacoEnvironment = {
  getWorker: () => new editorWorker(),
};

interface Vista {
  editor: monaco.editor.IStandaloneCodeEditor;
  estados: Map<number, monaco.editor.ICodeEditorViewState | null>;
}
let principal: Vista | null = null;
let secundaria: Vista | null = null;
let activa: Vista | null = null;
let alCambiarVista: ((tabId: number) => void) | null = null;
let alCambiarContenido: (() => void) | null = null;
const modelos = new Map<number, monaco.editor.ITextModel>();
const rutasModelo = new Map<number, string | null>();
export type EventoDocumento = { tipo: "abrir" | "cambiar" | "cerrar"; modelo: monaco.editor.ITextModel; ruta: string | null; cambios?: monaco.editor.IModelContentChangedEvent };
const observadores = new Set<(evento: EventoDocumento) => void>();
function emitirDocumento(evento: EventoDocumento): void { observadores.forEach((f) => f(evento)); }
export function observarDocumentos(f: (evento: EventoDocumento) => void): void { observadores.add(f); }
export function documentosAbiertos(): Array<{ modelo: monaco.editor.ITextModel; ruta: string | null }> {
  return [...modelos].map(([id, modelo]) => ({ modelo, ruta: rutasModelo.get(id) ?? null }));
}


/** Lenguaje Monaco por extensión (puertos del detector anterior). */
export function detectarLenguaje(ruta: string): string {
  const ext = ruta.split(".").pop()?.toLowerCase() ?? "";
  switch (ext) {
    case "rs": return "rust";
    case "py": case "pyw": return "python";
    case "js": case "mjs": case "cjs": return "javascript";
    case "ts": case "mts": case "cts": return "typescript";
    case "tsx": return "typescript";
    case "jsx": return "javascript";
    case "go": return "go";
    case "md": case "markdown": return "markdown";
    case "toml": return "toml";
    case "json": return "json";
    case "yaml": case "yml": return "yaml";
    case "html": case "htm": return "html";
    case "css": return "css";
    case "sh": case "bash": return "shell";
    case "c": case "h": return "c";
    case "cpp": case "hpp": case "cc": return "cpp";
    case "java": return "java";
    case "rb": return "ruby";
    case "php": return "php";
    case "swift": return "swift";
    case "kt": return "kotlin";
    case "sql": return "sql";
    case "xml": return "xml";
    default: return "plaintext";
  }
}

/** Sincroniza Monaco con las variables de la paleta activa. */
export function aplicarTemaEditor(tema: string, oscuro: boolean): void {
  const estilos = getComputedStyle(document.documentElement);
  const color = (nombre: string) => {
    const valor = estilos.getPropertyValue(nombre).trim();
    // WebKit puede abreviar #ffffff como #fff; Monaco exige seis dígitos.
    return /^#[\da-f]{3}$/i.test(valor)
      ? `#${[...valor.slice(1)].map((digito) => digito + digito).join("")}`
      : valor;
  };
  const nombre = `dazt-${tema}`;
  monaco.editor.defineTheme(nombre, {
    base: oscuro ? "vs-dark" : "vs",
    inherit: true,
    rules: [],
    colors: {
      "editor.background": color("--editor"),
      "editor.foreground": color("--texto"),
      "editorLineNumber.foreground": color("--linea-numero"),
      "editorLineNumber.activeForeground": color("--texto"),
      "editor.lineHighlightBackground": color("--linea"),
      "editor.selectionBackground": color("--seleccion"),
      "editorCursor.foreground": color("--verde"),
      "editorIndentGuide.background1": color("--guia"),
      "editorIndentGuide.activeBackground1": color("--guia-activa"),
    },
  });
  monaco.editor.setTheme(nombre);
}

function crearVista(contenedor: HTMLElement): Vista {
  const editor = monaco.editor.create(contenedor, {
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
    fontSize: 13,
    lineHeight: 21,
    padding: { top: 10 },
    minimap: { enabled: false },
    automaticLayout: true,
    scrollBeyondLastLine: false,
    glyphMargin: true,
  });
  const vista: Vista = { editor, estados: new Map() };
  editor.onDidChangeModelContent(() => alCambiarContenido?.());
  editor.onDidFocusEditorWidget(() => {
    activa = vista;
    const modelo = editor.getModel();
    for (const [id, documento] of modelos) {
      if (documento === modelo) { alCambiarVista?.(id); break; }
    }
  });
  return vista;
}

export function crearEditor(contenedor: HTMLElement, alCambiar: () => void, alEnfocar: (tabId: number) => void): void {
  aplicarTemaEditor("bosque", true);
  alCambiarContenido = alCambiar;
  alCambiarVista = alEnfocar;
  principal = crearVista(contenedor);
  activa = principal;
}

function asignarModelo(vista: Vista, tabId: number, ruta: string | null, contenido: string): void {
  const modelo = crearModelo(tabId, ruta, contenido);
  if (vista.editor.getModel() === modelo) return;
  for (const [id, documento] of modelos) {
    if (documento === vista.editor.getModel()) {
      vista.estados.set(id, vista.editor.saveViewState());
      break;
    }
  }
  vista.editor.setModel(modelo);
  const anterior = vista.estados.get(tabId);
  if (anterior) vista.editor.restoreViewState(anterior);
}

/** Muestra la pestaña activa, creando su modelo si falta. */
export function mostrarTab(estado: Estado, contenido: string): void {
  if (!activa) return;
  const tab = tabActual(estado);
  asignarModelo(activa, tab.id, tab.ruta, contenido);
  activa.editor.focus();
}

/** Añade una segunda vista sobre el documento activo. */
export function dividirEditor(contenedor: HTMLElement, tabId: number, ruta: string | null, contenido: string): void {
  if (!secundaria) secundaria = crearVista(contenedor);
  asignarModelo(secundaria, tabId, ruta, contenido);
  activa = secundaria;
  secundaria.editor.focus();
}

export function cerrarDivision(): void {
  if (!secundaria) return;
  const eraActiva = activa === secundaria;
  secundaria.editor.dispose();
  secundaria = null;
  if (eraActiva && principal) {
    activa = principal;
    principal.editor.focus();
  }
}

export function enfocarPrincipal(): void {
  if (!principal) return;
  activa = principal;
  principal.editor.focus();
}

export function documentosEnVistas(): { principal: number; secundaria: number; activa: "principal" | "secundaria" } | null {
  if (!principal || !secundaria) return null;
  let idPrincipal: number | undefined;
  let idSecundaria: number | undefined;
  for (const [id, modelo] of modelos) {
    if (principal.editor.getModel() === modelo) idPrincipal = id;
    if (secundaria.editor.getModel() === modelo) idSecundaria = id;
  }
  if (idPrincipal === undefined || idSecundaria === undefined) return null;
  return { principal: idPrincipal, secundaria: idSecundaria, activa: activa === secundaria ? "secundaria" : "principal" };
}

/** Sustituye una pestaña cerrada en todas las vistas que la mostraban. */
export function reemplazarEnVistas(cerrado: number, siguiente: number, ruta: string | null, contenido: string): void {
  const anterior = modelos.get(cerrado);
  for (const vista of [principal, secundaria]) {
    if (vista && anterior && vista.editor.getModel() === anterior) asignarModelo(vista, siguiente, ruta, contenido);
    vista?.estados.delete(cerrado);
  }
}

/** Crea el documento independientemente de la vista activa. */
export function crearModelo(tabId: number, ruta: string | null, contenido: string): monaco.editor.ITextModel {
  const existente = modelos.get(tabId);
  if (existente) return existente;
  const modelo = monaco.editor.createModel(contenido, ruta ? detectarLenguaje(ruta) : "plaintext");
  modelos.set(tabId, modelo);
  rutasModelo.set(tabId, ruta);
  modelo.onDidChangeContent((cambios) => emitirDocumento({ tipo: "cambiar", modelo, ruta: rutasModelo.get(tabId) ?? null, cambios }));
  emitirDocumento({ tipo: "abrir", modelo, ruta });
  return modelo;
}

export function contenidoActual(): string {
  return activa?.editor.getModel()?.getValue() ?? "";
}

export function buscarEnArchivo(reemplazar: boolean): void {
  activa?.editor.focus();
  activa?.editor.trigger("menu", reemplazar ? "editor.action.startFindReplaceAction" : "actions.find", null);
}

/** Sitúa el cursor en una coincidencia usando columnas UTF-16 de Monaco. */
export function irAUbicacion(linea: number, columna: number): void {
  if (!activa) return;
  activa.editor.setPosition({ lineNumber: linea, column: columna });
  activa.editor.revealPositionInCenter({ lineNumber: linea, column: columna });
  activa.editor.focus();
}

export function posicionActual(): { modelo: monaco.editor.ITextModel; posicion: monaco.Position } | null {
  const modelo = activa?.editor.getModel();
  const posicion = activa?.editor.getPosition();
  return modelo && posicion ? { modelo, posicion } : null;
}

/** Captura el documento activo para rechazar resultados obsoletos. */
export function capturarDocumento(): { modelo: monaco.editor.ITextModel; version: number; contenido: string } | null {
  const modelo = activa?.editor.getModel();
  return modelo ? { modelo, version: modelo.getVersionId(), contenido: modelo.getValue() } : null;
}

export function aplicarTransformacion(captura: { modelo: monaco.editor.ITextModel; version: number }, contenido: string): boolean {
  const editor = activa?.editor;
  if (!editor || editor.getModel() !== captura.modelo || captura.modelo.isDisposed() || captura.modelo.getVersionId() !== captura.version) return false;
  editor.pushUndoStop();
  editor.executeEdits("dazt-extension", [{ range: captura.modelo.getFullModelRange(), text: contenido }]);
  editor.pushUndoStop();
  editor.focus();
  return true;
}

/** Lee el modelo incluso cuando su pestaña no está activa. */
export function contenidoTab(tabId: number): string | null {
  return modelos.get(tabId)?.getValue() ?? null;
}

/** Modelo de una pestaña, si existe. */
export function modeloTab(tabId: number): monaco.editor.ITextModel | null {
  return modelos.get(tabId) ?? null;
}

/** Vistas (principal y/o división) que muestran este modelo. */
export function vistasDe(modelo: monaco.editor.ITextModel): monaco.editor.IStandaloneCodeEditor[] {
  const vistas: monaco.editor.IStandaloneCodeEditor[] = [];
  if (principal && principal.editor.getModel() === modelo) vistas.push(principal.editor);
  if (secundaria && secundaria.editor.getModel() === modelo) vistas.push(secundaria.editor);
  return vistas;
}

/** Reemplaza el contenido del modelo sin marcarlo como cambio externo. */
export function fijarContenido(tabId: number, contenido: string): void {
  modelos.get(tabId)?.setValue(contenido);
}

/** Re-detecta el lenguaje tras un guardar-como con otra extensión. */
export function fijarLenguaje(tabId: number, ruta: string): void {
  const modelo = modelos.get(tabId);
  if (modelo) {
    const anterior = rutasModelo.get(tabId) ?? null;
    if (anterior !== ruta) emitirDocumento({ tipo: "cerrar", modelo, ruta: anterior });
    rutasModelo.set(tabId, ruta);
    monaco.editor.setModelLanguage(modelo, detectarLenguaje(ruta));
    if (anterior !== ruta) emitirDocumento({ tipo: "abrir", modelo, ruta });
  }
}

export function descartarModelo(tabId: number): void {
  const modelo = modelos.get(tabId);
  if (modelo) emitirDocumento({ tipo: "cerrar", modelo, ruta: rutasModelo.get(tabId) ?? null });
  modelo?.dispose();
  modelos.delete(tabId);
  rutasModelo.delete(tabId);
}
