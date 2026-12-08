/** Menú de ajustes de la barra de título: tema, iconos y diálogos.
 *
 * Tema e Iconos son submenús laterales (se abren a la izquierda porque
 * el botón vive en la esquina derecha). Las acciones de cada panel se
 * quedan en su sitio porque son contextuales, no globales.
 */
import { esTemaIconos, leerTemaGuardado, type TemaIconos } from "./iconos";
import { esTemaVisual, leerPreferenciaTema, type TemaVisual } from "./temas";

export interface AccionesAjustes {
  alCambiarTema: (tema: TemaVisual) => void;
  alCambiarIconos: (tema: TemaIconos) => void;
  alElegirAccion: (id: "lenguaje-configurar" | "extensiones-abrir") => void;
}

/** Cablea el botón y el menú; `sincronizar` refleja cambios externos. */
export function iniciarAjustes(acciones: AccionesAjustes): {
  sincronizar: (tema: TemaVisual, iconos: TemaIconos) => void;
} {
  const boton = document.getElementById("btn-ajustes") as HTMLButtonElement | null;
  const menu = document.getElementById("menu-ajustes");
  if (!boton || !menu) return { sincronizar: () => {} };
  const radiosTema = [...menu.querySelectorAll<HTMLInputElement>('input[name="ajuste-tema"]')];
  const radiosIconos = [...menu.querySelectorAll<HTMLInputElement>('input[name="ajuste-iconos"]')];
  const padres = [...menu.querySelectorAll<HTMLButtonElement>("[data-submenu]")];
  const etiquetaTema = document.getElementById("menu-tema-actual");
  const etiquetaIconos = document.getElementById("menu-iconos-actual");

  const submenuDe = (padre: HTMLButtonElement): HTMLElement | null =>
    document.getElementById(padre.dataset.submenu ?? "") ?? null;
  const textoOpcion = (radios: HTMLInputElement[]): string =>
    radios.find((radio) => radio.checked)?.closest("label")?.textContent?.trim() ?? "";
  const refrescarEtiquetas = (): void => {
    if (etiquetaTema) etiquetaTema.textContent = textoOpcion(radiosTema);
    if (etiquetaIconos) etiquetaIconos.textContent = textoOpcion(radiosIconos);
  };
  const fijar = (tema: TemaVisual, iconos: TemaIconos): void => {
    for (const radio of radiosTema) radio.checked = radio.value === tema;
    for (const radio of radiosIconos) radio.checked = radio.value === iconos;
    refrescarEtiquetas();
  };
  fijar(leerPreferenciaTema(), leerTemaGuardado());

  const cerrarSubs = (): void => {
    for (const padre of padres) {
      padre.setAttribute("aria-expanded", "false");
      const sub = submenuDe(padre);
      if (sub) sub.hidden = true;
    }
  };
  const cerrarTodo = (): void => {
    cerrarSubs();
    menu.hidden = true;
    boton.setAttribute("aria-expanded", "false");
  };
  const mostrarSub = (padre: HTMLButtonElement): void => {
    const sub = submenuDe(padre);
    if (!sub) return;
    cerrarSubs();
    sub.hidden = false;
    padre.setAttribute("aria-expanded", "true");
  };
  const alternarSub = (padre: HTMLButtonElement): void => {
    const sub = submenuDe(padre);
    if (!sub || sub.hidden) mostrarSub(padre);
    else cerrarSubs();
  };
  const algunSubAbierto = (): boolean => padres.some((padre) => !(submenuDe(padre)?.hidden ?? true));

  boton.onclick = (evento) => {
    evento.stopPropagation();
    if (menu.hidden) {
      menu.hidden = false;
      boton.setAttribute("aria-expanded", "true");
    } else cerrarTodo();
  };
  document.addEventListener("click", (evento) => {
    if (!menu.hidden && !menu.contains(evento.target as Node)) cerrarTodo();
  });
  document.addEventListener("keydown", (evento) => {
    if (evento.key !== "Escape" || menu.hidden) return;
    if (algunSubAbierto()) cerrarSubs();
    else {
      cerrarTodo();
      boton.focus();
    }
  });
  for (const padre of padres) {
    padre.onclick = (evento) => {
      evento.stopPropagation();
      alternarSub(padre);
    };
    padre.onmouseenter = () => mostrarSub(padre);
  }
  for (const radio of radiosTema) {
    radio.onchange = () => {
      if (esTemaVisual(radio.value)) {
        acciones.alCambiarTema(radio.value);
        refrescarEtiquetas();
        cerrarTodo();
      }
    };
  }
  for (const radio of radiosIconos) {
    radio.onchange = () => {
      if (esTemaIconos(radio.value)) {
        acciones.alCambiarIconos(radio.value);
        refrescarEtiquetas();
        cerrarTodo();
      }
    };
  }
  for (const accion of menu.querySelectorAll<HTMLButtonElement>("[data-accion]")) {
    accion.onclick = () => {
      const id = accion.dataset.accion;
      cerrarTodo();
      if (id === "lenguaje-configurar" || id === "extensiones-abrir") acciones.alElegirAccion(id);
    };
  }
  return { sincronizar: fijar };
}
