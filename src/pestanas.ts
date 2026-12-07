/** Dibuja la barra de documentos y delega sus acciones. */
import { tituloTab, type Estado, type Tab } from "./estado";

export function dibujarPestanas(estado: Estado, modificada: (tab: Tab) => boolean, cerrar: (indice: number) => void, seleccionar: (indice: number) => void): void {
  const barra = document.getElementById("pestanas")!;
  barra.replaceChildren();
  estado.tabs.forEach((tab, indice) => {
    const dirty = modificada(tab);
    const div = document.createElement("div");
    div.className = `pestana${indice === estado.actual ? " activa" : ""}${dirty ? " modificada" : ""}`;
    div.setAttribute("role", "tab");
    div.setAttribute("aria-selected", String(indice === estado.actual));
    div.tabIndex = 0;
    const icono = document.createElement("span");
    icono.innerHTML = '<svg class="icono" aria-hidden="true"><use href="#i-file"></use></svg>';
    const nombre = document.createElement("span");
    nombre.className = "nombre";
    nombre.textContent = tituloTab(tab, dirty);
    const boton = document.createElement("button");
    boton.className = "cerrar boton-icono";
    boton.title = "Cerrar pestaña";
    boton.setAttribute("aria-label", `Cerrar ${tituloTab(tab, false)}`);
    boton.innerHTML = '<svg class="icono" aria-hidden="true"><use href="#i-close"></use></svg>';
    boton.onclick = (evento) => { evento.stopPropagation(); cerrar(indice); };
    div.append(icono, nombre, boton);
    div.onclick = () => seleccionar(indice);
    div.onkeydown = (evento) => {
      if (evento.target === div && (evento.key === "Enter" || evento.key === " ")) { evento.preventDefault(); div.click(); }
    };
    barra.appendChild(div);
  });
}
