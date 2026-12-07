/** Gestión de extensiones locales; ninguna se habilita al instalarse. */
import { invoke } from "@tauri-apps/api/core";
import { ask, open } from "@tauri-apps/plugin-dialog";
import { aplicarTransformacion, capturarDocumento } from "./editor";

interface Comando { id: string; nombre: string; exportacion: string }
interface Extension { manifiesto: { id: string; nombre: string; version: string; permisos: string[]; comandos: Comando[] }; habilitada: boolean }
interface Resultado { texto: string; transforma: boolean }
type Solicitud = { accion: string; id?: string; comando?: string; manifiesto?: string; modulo?: string; habilitada?: boolean; texto?: string };
const accion = <T>(solicitud: Solicitud) => invoke<T>("extensiones_accion", { solicitud });

export function abrirExtensiones(alEstado: (mensaje: string) => void): void {
  const dialogo = document.createElement("dialog");
  dialogo.className = "git-dialogo extensiones-dialogo";
  dialogo.setAttribute("aria-label", "Extensiones locales");
  dialogo.innerHTML = `<div class="git-dialogo-cabecera"><strong>Extensiones locales</strong><button class="git-boton ext-cerrar">Cerrar</button></div>
    <div class="ext-contenido"><p>Los módulos se ejecutan aislados y quedan deshabilitados al instalarlos.</p>
    <button class="git-boton ext-instalar">Instalar extensión local…</button><p class="ext-estado" aria-live="polite"></p><div class="ext-lista"></div></div>`;
  const estado = dialogo.querySelector<HTMLElement>(".ext-estado")!;
  const lista = dialogo.querySelector<HTMLElement>(".ext-lista")!;
  const instalar = dialogo.querySelector<HTMLButtonElement>(".ext-instalar")!;
  let ocupado = false;
  const boton = (texto: string, alPulsar: () => void) => {
    const nodo = document.createElement("button");
    nodo.type = "button";
    nodo.className = "git-boton";
    nodo.textContent = texto;
    nodo.disabled = ocupado;
    nodo.onclick = alPulsar;
    return nodo;
  };
  async function actualizar(): Promise<void> {
    lista.replaceChildren();
    try {
      const extensiones = await accion<Extension[]>({ accion: "listar" });
      if (!dialogo.open) return;
      if (!extensiones.length) { lista.textContent = "No hay extensiones instaladas."; return; }
      for (const extension of extensiones) {
        const m = extension.manifiesto;
        const tarjeta = document.createElement("section");
        tarjeta.className = "ext-tarjeta";
        const titulo = document.createElement("strong");
        titulo.textContent = `${m.nombre} · ${m.version}`;
        const detalle = document.createElement("p");
        detalle.textContent = `Origen: local · ${extension.habilitada ? "Habilitada" : "Deshabilitada"} · Permisos: ${m.permisos.includes("editor.write") ? "leer y reemplazar el documento activo" : "ninguno"}`;
        const controles = document.createElement("div");
        controles.className = "ext-acciones";
        controles.append(boton(extension.habilitada ? "Deshabilitar" : "Habilitar", () => void (async () => {
          if (!extension.habilitada && m.permisos.includes("editor.write") && !(await ask(`La extensión ${m.nombre} podrá leer y reemplazar el documento activo cuando ejecutes uno de sus comandos. ¿Habilitarla?`, { title: "Permisos de extensión", kind: "warning", okLabel: "Habilitar", cancelLabel: "Cancelar" }))) return;
          await operar({ accion: "habilitar", id: m.id, habilitada: !extension.habilitada }, "Permisos actualizados.");
        })()));
        controles.append(boton("Eliminar", () => void (async () => {
          if (!(await ask(`¿Eliminar la extensión local ${m.nombre}?`, { title: "Eliminar extensión", kind: "warning", okLabel: "Eliminar", cancelLabel: "Cancelar" }))) return;
          await operar({ accion: "eliminar", id: m.id }, "Extensión eliminada.");
        })()));
        tarjeta.append(titulo, detalle, controles);
        if (extension.habilitada) {
          for (const comando of m.comandos) {
            const ejecutar = boton(`▶ ${comando.nombre}`, () => void ejecutarComando(extension, comando));
            ejecutar.classList.add("ext-comando");
            tarjeta.append(ejecutar);
          }
        }
        lista.append(tarjeta);
      }
    } catch (error) { estado.textContent = `Error al listar extensiones: ${error}`; alEstado(`error de extensiones: ${error}`); }
  }
  async function operar(solicitud: Solicitud, mensaje: string): Promise<void> {
    if (ocupado) return;
    ocupado = true;
    instalar.disabled = true;
    estado.textContent = "Procesando…";
    try { await accion(solicitud); estado.textContent = mensaje; }
    catch (error) { estado.textContent = `Error: ${error}`; alEstado(`error de extensiones: ${error}`); }
    finally { ocupado = false; instalar.disabled = false; await actualizar(); }
  }
  async function ejecutarComando(extension: Extension, comando: Comando): Promise<void> {
    if (ocupado) return;
    const transforma = extension.manifiesto.permisos.includes("editor.write");
    const captura = transforma ? capturarDocumento() : null;
    if (transforma && !captura) { estado.textContent = "No hay un documento activo."; return; }
    ocupado = true;
    instalar.disabled = true;
    estado.textContent = "Ejecutando comando…";
    try {
      const resultado = await accion<Resultado>({ accion: "ejecutar", id: extension.manifiesto.id, comando: comando.id, ...(captura ? { texto: captura.contenido } : {}) });
      if (resultado.transforma && captura) {
        dialogo.close();
        if (!aplicarTransformacion(captura, resultado.texto)) throw new Error("el documento cambió; no se aplicó el resultado");
        alEstado(`extensión: ${comando.nombre} aplicado`);
      } else estado.textContent = `Resultado: ${resultado.texto}`;
    } catch (error) { estado.textContent = `Error: ${error}`; alEstado(`error de extensiones: ${error}`); }
    finally { ocupado = false; instalar.disabled = false; }
  }
  instalar.onclick = () => void (async () => {
    const manifiesto = await open({ multiple: false, filters: [{ name: "Manifiesto JSON", extensions: ["json"] }] });
    if (typeof manifiesto !== "string") return;
    const modulo = await open({ multiple: false, filters: [{ name: "Módulo WebAssembly", extensions: ["wasm"] }] });
    if (typeof modulo !== "string") return;
    await operar({ accion: "instalar", manifiesto, modulo }, "Instalada y deshabilitada; revisa sus permisos antes de habilitarla.");
  })().catch((error: unknown) => { estado.textContent = `Error: ${error}`; alEstado(`error de extensiones: ${error}`); });
  dialogo.querySelector<HTMLButtonElement>(".ext-cerrar")!.onclick = () => dialogo.close();
  dialogo.addEventListener("close", () => dialogo.remove());
  document.body.append(dialogo);
  dialogo.showModal();
  void actualizar();
}
