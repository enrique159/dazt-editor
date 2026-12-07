/** Selector de archivos del proyecto, accesible desde el teclado. */
import { invoke } from "@tauri-apps/api/core";
interface ListaArchivos { archivos: string[]; truncado: boolean; ignorados_git: boolean; errores: number }

export async function abrirSelector(carpeta: string | null, abrir: (ruta: string) => Promise<unknown>, alEstado: (mensaje: string) => void): Promise<void> {
  if (!carpeta) { alEstado("error: abre una carpeta para usar apertura rápida"); return; }
  const dialogo = document.createElement("dialog");
  dialogo.className = "selector-archivos";
  dialogo.setAttribute("aria-label", "Abrir archivo rápidamente");
  dialogo.innerHTML = `<input class="selector-entrada" aria-label="Filtrar archivos" placeholder="Escribe el nombre de un archivo" autocomplete="off" />
    <p class="selector-aviso" aria-live="polite">Cargando archivos…</p><div class="selector-lista" role="listbox"></div>`;
  const entrada = dialogo.querySelector<HTMLInputElement>("input")!;
  const aviso = dialogo.querySelector<HTMLElement>(".selector-aviso")!;
  const lista = dialogo.querySelector<HTMLElement>(".selector-lista")!;
  let archivos: string[] = [];
  let visibles: string[] = [];
  let indice = 0;
  let nota = "";
  const relativo = (ruta: string) => ruta.slice(carpeta.length).replace(/^[\\/]/, "");
  function pintar(): void {
    lista.replaceChildren();
    const filtro = entrada.value.toLocaleLowerCase();
    visibles = archivos.filter((ruta) => relativo(ruta).toLocaleLowerCase().includes(filtro)).slice(0, 100);
    indice = Math.min(indice, Math.max(0, visibles.length - 1));
    aviso.textContent = `${visibles.length} archivos mostrados${nota}`;
    visibles.forEach((ruta, numero) => {
      const boton = document.createElement("button");
      boton.type = "button";
      boton.className = `selector-opcion${numero === indice ? " activa" : ""}`;
      boton.setAttribute("role", "option");
      boton.setAttribute("aria-selected", String(numero === indice));
      boton.textContent = relativo(ruta);
      boton.onclick = () => void elegir(ruta);
      lista.append(boton);
    });
    lista.querySelector<HTMLElement>(".activa")?.scrollIntoView({ block: "nearest" });
  }
  async function elegir(ruta: string): Promise<void> {
    dialogo.close();
    try { await abrir(ruta); } catch (error) { alEstado(`error al abrir: ${error}`); }
  }
  entrada.addEventListener("input", () => { indice = 0; pintar(); });
  entrada.addEventListener("keydown", (evento) => {
    if (evento.key === "ArrowDown" || evento.key === "ArrowUp") {
      evento.preventDefault();
      indice = Math.max(0, Math.min(visibles.length - 1, indice + (evento.key === "ArrowDown" ? 1 : -1)));
      pintar();
    } else if (evento.key === "Enter" && visibles[indice]) {
      evento.preventDefault();
      void elegir(visibles[indice]);
    }
  });
  dialogo.addEventListener("close", () => dialogo.remove());
  document.body.append(dialogo);
  dialogo.showModal();
  entrada.focus();
  try {
    const resultado = await invoke<ListaArchivos>("archivos_proyecto", { carpeta });
    if (!dialogo.open) return;
    archivos = resultado.archivos;
    nota = `${resultado.truncado ? " · límite de archivos alcanzado" : ""}${resultado.errores ? ` · ${resultado.errores} inaccesibles` : ""}${resultado.ignorados_git ? "" : " · sin reglas de Git"}`;
    pintar();
  } catch (error) {
    if (dialogo.open) aviso.textContent = `Error al listar archivos: ${error}`;
  }
}
