/** Explorador de la carpeta: árbol perezoso con directorios primero. */

import { invoke } from "@tauri-apps/api/core";

export interface Entrada {
  nombre: string;
  ruta: string;
  es_dir: boolean;
}

export async function listarDir(ruta: string): Promise<Entrada[]> {
  return invoke<Entrada[]>("listar_dir", { ruta });
}

/**
 * Dibuja el árbol dentro de `contenedor`. Llama a `alAbrirArchivo` con la
 * ruta al hacer clic en un archivo.
 */
export function dibujarArbol(
  contenedor: HTMLElement,
  raiz: string,
  expandidos: Set<string>,
  alAbrirArchivo: (ruta: string) => void,
  alCambiar: () => void,
): void {
  contenedor.innerHTML = "";
  const titulo = raiz.split(/[\\/]/).filter(Boolean).pop() || raiz;
  const cab = document.createElement("div");
  cab.className = "nodo raiz";
  cab.innerHTML = '<svg class="icono" aria-hidden="true"><use href="#i-folder"></use></svg><span class="nodo-nombre"></span>';
  cab.querySelector(".nodo-nombre")!.textContent = titulo;
  cab.title = raiz;
  contenedor.appendChild(cab);
  void dibujarNivel(contenedor, raiz, expandidos, 1, alAbrirArchivo, alCambiar);
}

async function dibujarNivel(
  contenedor: HTMLElement,
  dir: string,
  expandidos: Set<string>,
  nivel: number,
  alAbrirArchivo: (ruta: string) => void,
  alCambiar: () => void,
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
    if (e.es_dir) {
      const abierto = expandidos.has(e.ruta);
      div.innerHTML = '<svg class="icono flecha" aria-hidden="true"><use href="#i-chevron"></use></svg><svg class="icono" aria-hidden="true"><use href="#i-folder"></use></svg><span class="nodo-nombre"></span>';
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
        await dibujarNivel(contenedor, e.ruta, expandidos, nivel + 1, alAbrirArchivo, alCambiar);
      }
    } else {
      div.innerHTML = '<svg class="icono flecha" aria-hidden="true"></svg><svg class="icono" aria-hidden="true"><use href="#i-file"></use></svg><span class="nodo-nombre"></span>';
      div.querySelector(".nodo-nombre")!.textContent = e.nombre;
      div.title = e.ruta;
      div.onclick = () => alAbrirArchivo(e.ruta);
      contenedor.appendChild(div);
    }
  }
}
