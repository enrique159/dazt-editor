/** Búsqueda en los archivos guardados de la carpeta abierta. */
import { invoke } from "@tauri-apps/api/core";

interface Coincidencia { ruta: string; linea: number; columna: number; texto: string }
interface Resultado { coincidencias: Coincidencia[]; truncado: boolean; ignorados_git: boolean; errores: number }

export function crearPanelBusqueda(contenedor: HTMLElement, carpetaActual: () => string | null, alAbrir: (resultado: Coincidencia) => Promise<void>) {
  contenedor.innerHTML = `<form class="busqueda-formulario">
    <input class="busqueda-entrada" type="search" aria-label="Buscar en el proyecto" placeholder="Buscar en archivos" />
    <div class="busqueda-opciones">
      <label title="Distinguir mayúsculas"><input type="checkbox" name="mayusculas" /> Aa</label>
      <label title="Usar expresión regular"><input type="checkbox" name="expresion" /> .*</label>
      <button type="submit" class="git-boton">Buscar</button>
    </div>
  </form><p class="busqueda-aviso">Busca en los archivos guardados en disco.</p><div class="busqueda-resultados" aria-live="polite"></div>`;
  const formulario = contenedor.querySelector<HTMLFormElement>("form")!;
  const entrada = contenedor.querySelector<HTMLInputElement>(".busqueda-entrada")!;
  const expresion = contenedor.querySelector<HTMLInputElement>('[name="expresion"]')!;
  const mayusculas = contenedor.querySelector<HTMLInputElement>('[name="mayusculas"]')!;
  const resultados = contenedor.querySelector<HTMLElement>(".busqueda-resultados")!;
  let secuencia = 0;
  async function buscar(): Promise<void> {
    const id = ++secuencia;
    const carpeta = carpetaActual();
    const consulta = entrada.value;
    resultados.replaceChildren();
    if (!carpeta || !consulta) {
      resultados.textContent = carpeta ? "Escribe un texto para buscar." : "Abre una carpeta para buscar.";
      return;
    }
    resultados.textContent = "Buscando…";
    try {
      const salida = await invoke<Resultado>("buscar_proyecto", { carpeta, consulta, expresion: expresion.checked, mayusculas: mayusculas.checked });
      if (id !== secuencia || carpeta !== carpetaActual()) return;
      resultados.replaceChildren();
      const resumen = document.createElement("p");
      resumen.className = "busqueda-resumen";
      resumen.textContent = `${salida.coincidencias.length} coincidencias${salida.truncado ? " (límite alcanzado)" : ""}${salida.errores ? ` · ${salida.errores} archivos inaccesibles` : ""}`;
      resultados.append(resumen);
      if (!salida.ignorados_git) {
        const aviso = document.createElement("p");
        aviso.className = "busqueda-aviso";
        aviso.textContent = "Sin reglas de exclusión de Git; se omiten .git, node_modules, target y dist.";
        resultados.append(aviso);
      }
      for (const coincidencia of salida.coincidencias) {
        const boton = document.createElement("button");
        boton.className = "busqueda-coincidencia";
        boton.type = "button";
        const ruta = document.createElement("span");
        ruta.className = "busqueda-ruta";
        ruta.textContent = `${coincidencia.ruta.slice(carpeta.length).replace(/^[\\/]/, "")}:${coincidencia.linea}:${coincidencia.columna}`;
        const texto = document.createElement("span");
        texto.className = "busqueda-texto";
        texto.textContent = coincidencia.texto;
        boton.append(ruta, texto);
        boton.onclick = () => void alAbrir(coincidencia);
        resultados.append(boton);
      }
    } catch (error) {
      if (id === secuencia) resultados.textContent = `Error al buscar: ${error}`;
    }
  }
  for (const campo of [entrada, expresion, mayusculas]) {
    campo.addEventListener("input", () => {
      secuencia++;
      resultados.textContent = "La búsqueda cambió; pulsa Buscar para actualizar los resultados.";
    });
  }
  formulario.onsubmit = (evento) => { evento.preventDefault(); void buscar(); };
  return {
    enfocar(): void { entrada.focus(); entrada.select(); },
    actualizar(): void { secuencia++; resultados.textContent = carpetaActual() ? "Busca en la carpeta abierta." : "Abre una carpeta para buscar."; },
  };
}
