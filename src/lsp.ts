/** Gestión explícita de servidores de lenguaje por carpeta y lenguaje. */
import * as monaco from "monaco-editor/editor/editor.api";
import { documentosAbiertos, observarDocumentos, posicionActual, type EventoDocumento } from "./editor";
import { ClienteLsp } from "./lsp-transporte";
import { publicarDiagnosticos, registrarProveedores, type ConexionDocumento } from "./lsp-proveedores";

type Lenguaje = "typescript" | "python" | "rust";
interface Documento { uri: string; version: number }
interface Sesion { cliente: ClienteLsp; lenguaje: Lenguaje; carpeta: string; documentos: Map<monaco.editor.ITextModel, Documento>; capacidades: Record<string, unknown>; sincronizacion: number; lista: boolean }
const opciones: Record<Lenguaje, { ejecutable: string; argumentos: string }> = {
  typescript: { ejecutable: "typescript-language-server", argumentos: "--stdio" },
  python: { ejecutable: "pylsp", argumentos: "" },
  rust: { ejecutable: "rust-analyzer", argumentos: "" },
};
function familia(lenguaje: string): Lenguaje | null {
  return lenguaje === "javascript" || lenguaje === "typescript" ? "typescript" : lenguaje === "python" || lenguaje === "rust" ? lenguaje : null;
}
function uriArchivo(ruta: string): string { return monaco.Uri.file(ruta).toString(); }

export function crearGestorLsp(carpetaActual: () => string | null, alEstado: (mensaje: string) => void, abrirUbicacion: (ruta: string, linea: number, columna: number) => Promise<void>) {
  const sesiones = new Map<Lenguaje, Sesion>();
  const conexion = (modelo: monaco.editor.ITextModel): ConexionDocumento | undefined => {
    const lenguaje = familia(modelo.getLanguageId());
    const sesion = lenguaje ? sesiones.get(lenguaje) : undefined;
    const documento = sesion?.documentos.get(modelo);
    return sesion?.lista && documento ? { cliente: sesion.cliente, uri: documento.uri, capacidades: sesion.capacidades } : undefined;
  };
  registrarProveedores(conexion);
  function abrir(sesion: Sesion, modelo: monaco.editor.ITextModel, ruta: string | null): void {
    if (!ruta || sesion.documentos.has(modelo) || familia(modelo.getLanguageId()) !== sesion.lenguaje) return;
    const uri = uriArchivo(ruta);
    const raiz = uriArchivo(sesion.carpeta).replace(/\/$/, "");
    if (!uri.startsWith(`${raiz}/`)) return;
    const version = modelo.getVersionId();
    sesion.documentos.set(modelo, { uri, version });
    sesion.cliente.notificar("textDocument/didOpen", { textDocument: { uri, languageId: modelo.getLanguageId(), version, text: modelo.getValue() } });
  }
  function cerrar(sesion: Sesion, modelo: monaco.editor.ITextModel): void {
    const documento = sesion.documentos.get(modelo);
    if (!documento) return;
    sesion.documentos.delete(modelo);
    monaco.editor.setModelMarkers(modelo, "dazt-lsp", []);
    sesion.cliente.notificar("textDocument/didClose", { textDocument: { uri: documento.uri } });
  }
  function evento(evento: EventoDocumento): void {
    for (const sesion of sesiones.values()) {
      if (!sesion.lista) continue;
      if (evento.tipo === "abrir") abrir(sesion, evento.modelo, evento.ruta);
      if (evento.tipo === "cerrar") cerrar(sesion, evento.modelo);
      if (evento.tipo === "cambiar") {
        const documento = sesion.documentos.get(evento.modelo);
        if (!documento || !sesion.sincronizacion) continue;
        documento.version = evento.modelo.getVersionId();
        const cambios = sesion.sincronizacion === 2 && evento.cambios ? evento.cambios.changes.map((c) => ({
          range: { start: { line: c.range.startLineNumber - 1, character: c.range.startColumn - 1 }, end: { line: c.range.endLineNumber - 1, character: c.range.endColumn - 1 } }, text: c.text,
        })) : [{ text: evento.modelo.getValue() }];
        sesion.cliente.notificar("textDocument/didChange", { textDocument: { uri: documento.uri, version: documento.version }, contentChanges: cambios });
      }
    }
  }
  observarDocumentos(evento);
  function recibir(sesion: Sesion, metodo: string, parametros: unknown): void {
    if (metodo === "window/showMessage" && parametros && typeof parametros === "object" && "message" in parametros) {
      alEstado(`lenguaje: ${String(parametros.message)}`);
    }
    if (metodo !== "textDocument/publishDiagnostics" || !parametros || typeof parametros !== "object") return;
    const datos = parametros as { uri?: string; version?: number; diagnostics?: unknown[] };
    for (const [modelo, documento] of sesion.documentos) {
      if (datos.uri !== documento.uri || modelo.isDisposed() || !Array.isArray(datos.diagnostics)) continue;
      if (typeof datos.version === "number" && datos.version !== documento.version) continue;
      publicarDiagnosticos(modelo, datos.diagnostics);
    }
  }
  async function detener(lenguaje: Lenguaje): Promise<void> {
    const sesion = sesiones.get(lenguaje);
    if (!sesion) return;
    sesiones.delete(lenguaje);
    for (const modelo of sesion.documentos.keys()) if (!modelo.isDisposed()) monaco.editor.setModelMarkers(modelo, "dazt-lsp", []);
    await sesion.cliente.detener();
  }
  async function detenerTodo(): Promise<void> { await Promise.all([...sesiones.keys()].map(detener)); }
  async function iniciar(lenguaje: Lenguaje, carpeta: string, ejecutable: string, argumentos: string[]): Promise<void> {
    await detener(lenguaje);
    let sesion: Sesion;
    const cliente = new ClienteLsp((metodo, params) => recibir(sesion, metodo, params), (error) => {
      alEstado(error);
      if (sesiones.get(lenguaje) === sesion) void detener(lenguaje).catch((fallo: unknown) => alEstado(`error de lenguaje: ${fallo}`));
    });
    sesion = { cliente, lenguaje, carpeta, documentos: new Map(), capacidades: {}, sincronizacion: 0, lista: false };
    sesiones.set(lenguaje, sesion);
    try {
      await cliente.iniciar(carpeta, ejecutable, argumentos);
      const resultado = await cliente.solicitar("initialize", { processId: null, rootUri: uriArchivo(carpeta), capabilities: { general: { positionEncodings: ["utf-16"] }, textDocument: { publishDiagnostics: { versionSupport: true }, synchronization: {}, hover: { contentFormat: ["markdown", "plaintext"] }, completion: { completionItem: { snippetSupport: true } } } }, workspaceFolders: [{ uri: uriArchivo(carpeta), name: carpeta.split(/[\\/]/).pop() || carpeta }] }) as { capabilities?: Record<string, unknown> };
      if (sesiones.get(lenguaje) !== sesion || carpetaActual() !== carpeta) { await cliente.detener(); return; }
      sesion.capacidades = resultado?.capabilities ?? {};
      const sync = sesion.capacidades.textDocumentSync;
      sesion.sincronizacion = typeof sync === "number" ? sync : sync && typeof sync === "object" && "change" in sync ? Number(sync.change) : 0;
      if (sesion.capacidades.positionEncoding && sesion.capacidades.positionEncoding !== "utf-16") throw new Error("el servidor no admite posiciones UTF-16");
      sesion.lista = true;
      cliente.notificar("initialized", {});
      for (const documento of documentosAbiertos()) abrir(sesion, documento.modelo, documento.ruta);
      alEstado(`servidor ${lenguaje} conectado`);
    } catch (error) {
      if (sesiones.get(lenguaje) === sesion) sesiones.delete(lenguaje);
      await cliente.detener();
      throw error;
    }
  }
  async function irADefinicion(): Promise<void> {
    const actual = posicionActual();
    if (!actual) return;
    const documento = conexion(actual.modelo);
    if (!documento?.capacidades.definitionProvider) { alEstado("error: el servidor no ofrece ir a definición"); return; }
    const version = actual.modelo.getVersionId();
    try {
      const respuesta = await documento.cliente.solicitar("textDocument/definition", {
        textDocument: { uri: documento.uri }, position: { line: actual.posicion.lineNumber - 1, character: actual.posicion.column - 1 },
      });
      if (actual.modelo.isDisposed() || actual.modelo.getVersionId() !== version || conexion(actual.modelo)?.cliente !== documento.cliente) {
        alEstado("error: el documento cambió durante la búsqueda de definición"); return;
      }
      const ubicacion = (Array.isArray(respuesta) ? respuesta[0] : respuesta) as { uri?: unknown; range?: { start?: { line?: unknown; character?: unknown } }; targetUri?: unknown; targetSelectionRange?: { start?: { line?: unknown; character?: unknown } } } | null;
      const uri = ubicacion?.uri ?? ubicacion?.targetUri;
      const inicio = (ubicacion?.range ?? ubicacion?.targetSelectionRange)?.start;
      if (typeof uri !== "string" || !inicio || typeof inicio.line !== "number" || typeof inicio.character !== "number" || inicio.line < 0 || inicio.character < 0) {
        alEstado("No se encontró una definición disponible"); return;
      }
      const destino = monaco.Uri.parse(uri);
      if (destino.scheme !== "file") { alEstado("error: la definición no es un archivo local"); return; }
      await abrirUbicacion(destino.fsPath, inicio.line + 1, inicio.character + 1);
    } catch (error) { alEstado(`error al buscar definición: ${error}`); }
  }
  function abrirDialogo(): void {
    const carpeta = carpetaActual();
    if (!carpeta) { alEstado("error: abre una carpeta para configurar un servidor de lenguaje"); return; }
    const dialogo = document.createElement("dialog");
    dialogo.className = "git-dialogo git-dialogo-pequeno lsp-dialogo";
    dialogo.setAttribute("aria-label", "Servidores de lenguaje");
    dialogo.innerHTML = `<form><div class="git-dialogo-cabecera"><strong>Servidores de lenguaje</strong><button type="button" class="git-boton lsp-cerrar">Cerrar</button></div>
      <div class="lsp-contenido"><p>Conectar ejecuta el programa indicado con acceso a la carpeta del proyecto. Usa solo servidores de confianza.</p>
      <label>Lenguaje<select name="lenguaje"><option value="typescript">JavaScript / TypeScript</option><option value="python">Python</option><option value="rust">Rust</option></select></label>
      <label>Ejecutable<input name="ejecutable" required /></label>
      <label>Argumentos (uno por línea)<textarea name="argumentos" rows="3"></textarea></label>
      <p class="lsp-estado" aria-live="polite"></p><div class="lsp-acciones"><button type="submit" class="git-boton git-primario">Conectar</button><button type="button" class="git-boton lsp-detener">Desconectar</button></div></div></form>`;
    const formulario = dialogo.querySelector<HTMLFormElement>("form")!;
    const lenguaje = dialogo.querySelector<HTMLSelectElement>('[name="lenguaje"]')!;
    const ejecutable = dialogo.querySelector<HTMLInputElement>('[name="ejecutable"]')!;
    const argumentos = dialogo.querySelector<HTMLTextAreaElement>('[name="argumentos"]')!;
    const estado = dialogo.querySelector<HTMLElement>(".lsp-estado")!;
    const conectar = dialogo.querySelector<HTMLButtonElement>('[type="submit"]')!;
    const desconectar = dialogo.querySelector<HTMLButtonElement>(".lsp-detener")!;
    const actualizar = () => {
      const seleccionado = lenguaje.value as Lenguaje;
      ejecutable.value = opciones[seleccionado].ejecutable;
      argumentos.value = opciones[seleccionado].argumentos;
      estado.textContent = sesiones.has(seleccionado) ? "Servidor conectado o iniciando." : "Servidor desconectado.";
    };
    lenguaje.onchange = actualizar;
    dialogo.querySelector<HTMLButtonElement>(".lsp-cerrar")!.onclick = () => dialogo.close();
    desconectar.onclick = () => void detener(lenguaje.value as Lenguaje).then(actualizar).catch((error: unknown) => { estado.textContent = String(error); });
    formulario.onsubmit = (evento) => {
      evento.preventDefault();
      const seleccionado = lenguaje.value as Lenguaje;
      if (!ejecutable.value.trim() || carpetaActual() !== carpeta) { estado.textContent = "Comprueba el ejecutable y la carpeta abierta."; return; }
      conectar.disabled = true;
      estado.textContent = "Conectando…";
      void iniciar(seleccionado, carpeta, ejecutable.value.trim(), argumentos.value.split("\n").map((v) => v.trim()).filter(Boolean))
        .then(() => { if (dialogo.open) estado.textContent = "Servidor conectado."; })
        .catch((error: unknown) => { if (dialogo.open) estado.textContent = `No se pudo conectar: ${error}`; alEstado(`error de lenguaje: ${error}`); })
        .finally(() => { conectar.disabled = false; });
    };
    dialogo.addEventListener("close", () => dialogo.remove());
    document.body.append(dialogo);
    actualizar();
    dialogo.showModal();
  }
  return { abrirDialogo, detenerTodo, irADefinicion };
}
