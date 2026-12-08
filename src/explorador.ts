/** Explorador de la carpeta: árbol perezoso con directorios primero. */

import { invoke } from "@tauri-apps/api/core";
import { iconoPara } from "./iconos";

/** Icono de una entrada: imagen a color o símbolo integrado como repliegue. */
function htmlIcono(referencia: string): string {
  if (referencia.startsWith("#")) {
    return `<svg class="icono" aria-hidden="true"><use href="${referencia}"></use></svg>`;
  }
  return `<img class="icono" aria-hidden="true" draggable="false" src="${referencia}" alt="">`;
}

export interface Entrada {
  nombre: string;
  ruta: string;
  es_dir: boolean;
  /** Contemplado por las reglas de exclusión de Git: se muestra atenuado. */
  ignorado: boolean;
  /** Cambio respecto a Git: colorea el nombre (verde/amarillo). */
  estado: "nuevo" | "modificado" | null;
}

/** Clases visuales de una entrada según su estado Git. */
function clasesGit(entrada: Entrada): string {
  let clases = "";
  if (entrada.ignorado) clases += " ignorado";
  if (entrada.estado) clases += ` ${entrada.estado}`;
  return clases;
}

export async function listarDir(ruta: string): Promise<Entrada[]> {
  return invoke<Entrada[]>("listar_dir", { ruta });
}

/**
 * Dibuja el árbol dentro de `contenedor`. Llama a `alAbrirArchivo` con la
 * ruta al hacer clic en un archivo y a `alMenu` con el clic derecho.
 */
export function dibujarArbol(
  contenedor: HTMLElement,
  raiz: string,
  expandidos: Set<string>,
  alAbrirArchivo: (ruta: string) => void,
  alCambiar: () => void,
  alMenu: (x: number, y: number, entrada: Entrada) => void,
): void {
  contenedor.innerHTML = "";
  const titulo = raiz.split(/[\\/]/).filter(Boolean).pop() || raiz;
  const cab = document.createElement("div");
  cab.className = "nodo raiz";
  cab.innerHTML = `${htmlIcono(iconoPara(titulo, raiz, true, true))}<span class="nodo-nombre"></span>`;
  cab.querySelector(".nodo-nombre")!.textContent = titulo;
  cab.title = raiz;
  contenedor.appendChild(cab);
  void dibujarNivel(contenedor, raiz, expandidos, 1, alAbrirArchivo, alCambiar, alMenu);
}

async function dibujarNivel(
  contenedor: HTMLElement,
  dir: string,
  expandidos: Set<string>,
  nivel: number,
  alAbrirArchivo: (ruta: string) => void,
  alCambiar: () => void,
  alMenu: (x: number, y: number, entrada: Entrada) => void,
): Promise<void> {
  let entradas: Entrada[];
  try {
    entradas = await listarDir(dir);
  } catch (e) {
    const err = document.createElement("div");
    err.className = "nodo error";
    err.textContent = `error: ${e}`;
    contenedor.appendChild(err);
    return;
  }
  for (const e of entradas) {
    const div = document.createElement("button");
    div.type = "button";
    div.className = "nodo";
    div.style.paddingLeft = `${8 + (nivel - 1) * 12}px`;
    div.oncontextmenu = (evento) => {
      evento.preventDefault();
      alMenu(evento.clientX, evento.clientY, e);
    };
    if (e.es_dir) {
      const abierto = expandidos.has(e.ruta);
      div.className += clasesGit(e);
      div.innerHTML = `<svg class="icono flecha" aria-hidden="true"><use href="#i-chevron"></use></svg>${htmlIcono(iconoPara(e.nombre, e.ruta, true, abierto))}<span class="nodo-nombre"></span>`;
      div.querySelector(".nodo-nombre")!.textContent = e.nombre;
      div.setAttribute("aria-expanded", String(abierto));
      div.title = e.ruta;
      if (abierto) div.classList.add("abierto");
      div.onclick = () => {
        if (expandidos.has(e.ruta)) expandidos.delete(e.ruta);
        else expandidos.add(e.ruta);
        alCambiar();
      };
      contenedor.appendChild(div);
      if (abierto) {
        await dibujarNivel(contenedor, e.ruta, expandidos, nivel + 1, alAbrirArchivo, alCambiar, alMenu);
      }
    } else {
      div.className += clasesGit(e);
      div.innerHTML = `<svg class="icono flecha" aria-hidden="true"></svg>${htmlIcono(iconoPara(e.nombre, e.ruta, false, false))}<span class="nodo-nombre"></span>`;
      div.querySelector(".nodo-nombre")!.textContent = e.nombre;
      div.title = e.ruta;
      div.onclick = () => alAbrirArchivo(e.ruta);
      contenedor.appendChild(div);
    }
  }
}
