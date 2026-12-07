/** Guarda en almacenamiento local los documentos y la disposición de la sesión. */
import { contenidoTab, documentosEnVistas } from "./editor";
import type { Estado } from "./estado";
import { escribirSesion, type Sesion } from "./sesion";

export function crearRespaldo(estado: Estado, ponerEstado: (mensaje: string) => void) {
  let habilitado = true;
  let temporizador: number | undefined;
  function guardar(descartados: ReadonlySet<number> = new Set()): void {
    if (!habilitado) return;
    const sesion: Sesion = {
      version: 1,
      actual: estado.actual,
      carpeta: estado.carpeta,
      documentos: estado.tabs.map((tab) => ({
        ruta: tab.ruta,
        guardado: tab.guardado,
        contenido: descartados.has(tab.id) ? tab.guardado : contenidoTab(tab.id) ?? tab.guardado,
      })),
    };
    const vistas = documentosEnVistas();
    if (vistas) {
      const principal = estado.tabs.findIndex((tab) => tab.id === vistas.principal);
      const secundaria = estado.tabs.findIndex((tab) => tab.id === vistas.secundaria);
      if (principal >= 0 && secundaria >= 0) {
        sesion.division = { orientacion: document.getElementById("editores")?.classList.contains("vertical") ? "abajo" : "lado", principal, secundaria, activa: vistas.activa };
      }
    }
    try {
      escribirSesion(sesion);
    } catch (error) {
      ponerEstado(`error al respaldar la sesión: ${error}`);
    }
  }
  return {
    guardar,
    deshabilitar(): void { habilitado = false; },
    cancelar(): void { window.clearTimeout(temporizador); },
    programar(): void {
      window.clearTimeout(temporizador);
      temporizador = window.setTimeout(() => guardar(), 300);
    },
  };
}
