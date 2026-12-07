/** Detecta cambios externos sin reemplazar modificaciones recientes del editor. */
import { invoke } from "@tauri-apps/api/core";
import { ask } from "@tauri-apps/plugin-dialog";
import { contenidoTab, fijarContenido } from "./editor";
import { tabActual, tituloTab, type Estado } from "./estado";

export function crearVigilancia(estado: Estado, ponerEstado: (mensaje: string) => void, refrescar: () => void, cerrando: () => boolean) {
  let verificando = false;
  const cambiosVistos = new Map<number, string>();
  const errores = new Set<number>();
  function olvidar(id: number): void {
    cambiosVistos.delete(id);
    errores.delete(id);
  }
  async function verificar(): Promise<void> {
    if (verificando || cerrando() || !document.hasFocus()) return;
    const tab = tabActual(estado);
    const ruta = tab.ruta;
    if (!ruta) return;
    verificando = true;
    try {
      const disco = await invoke<string>("leer_archivo", { ruta });
      errores.delete(tab.id);
      if (tab.ruta !== ruta || !estado.tabs.includes(tab) || disco === tab.guardado || cambiosVistos.get(tab.id) === disco) return;
      cambiosVistos.set(tab.id, disco);
      const contenido = contenidoTab(tab.id);
      const modificado = (contenido ?? tab.guardado) !== tab.guardado;
      const recargar = await ask(
        `El archivo ${tituloTab(tab, false)} cambió en disco.${modificado ? " Recargar descartará los cambios del editor." : ""} ¿Quieres recargarlo?`,
        { title: "Cambios externos", kind: "warning", okLabel: "Recargar", cancelLabel: "Conservar" },
      );
      if (!recargar || tab.ruta !== ruta || !estado.tabs.includes(tab)) return;
      if (contenidoTab(tab.id) !== contenido || await invoke<string>("leer_archivo", { ruta }) !== disco) {
        cambiosVistos.delete(tab.id);
        ponerEstado("error: el archivo volvió a cambiar; no se recargó");
        return;
      }
      tab.guardado = disco;
      fijarContenido(tab.id, disco);
      cambiosVistos.delete(tab.id);
      refrescar();
      ponerEstado(`recargado: ${tituloTab(tab, false)}`);
    } catch (error) {
      if (!errores.has(tab.id)) {
        errores.add(tab.id);
        ponerEstado(`error al verificar ${tituloTab(tab, false)}: ${error}`);
      }
    } finally {
      verificando = false;
    }
  }
  return {
    olvidar,
    iniciar(): void {
      window.addEventListener("focus", () => void verificar());
      window.setInterval(() => void verificar(), 5000);
    },
  };
}
