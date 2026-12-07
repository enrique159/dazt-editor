/** Panel gráfico para operaciones Git explícitas sobre la carpeta abierta. */
import { invoke } from "@tauri-apps/api/core";

export interface EntradaGit { ruta: string; indice: string; trabajo: string; origen: string | null }
export interface EstadoGit { raiz: string; rama: string; archivos: EntradaGit[] }

export function crearPanelGit(
  contenedor: HTMLElement,
  carpetaActual: () => string | null,
  alEstado: (mensaje: string) => void,
  alAbrir: (ruta: string) => void,
  confirmarArchivos: (ruta: string | null) => Promise<boolean>,
  alGit?: (estado: EstadoGit | null) => void,
): () => Promise<void> {
  let estado: EstadoGit | null = null;
  let ocupado = false;
  let borrador = "";
  let secuencia = 0;

  const elemento = <K extends keyof HTMLElementTagNameMap>(tag: K, clase: string, texto = "") => {
    const nodo = document.createElement(tag);
    nodo.className = clase;
    nodo.textContent = texto;
    return nodo;
  };
  const boton = (texto: string, titulo: string, alPulsar: () => void) => {
    const nodo = elemento("button", "git-boton", texto);
    nodo.type = "button";
    nodo.title = titulo;
    nodo.disabled = ocupado;
    nodo.onclick = alPulsar;
    return nodo;
  };
  const mostrarTexto = (titulo: string, texto: string) => {
    const dialogo = elemento("dialog", "git-dialogo");
    const cabecera = elemento("div", "git-dialogo-cabecera");
    cabecera.append(elemento("strong", "", titulo), boton("Cerrar", "Cerrar", () => dialogo.close()));
    const contenido = elemento("pre", "git-diff", texto || "No hay diferencias de texto para mostrar.");
    dialogo.append(cabecera, contenido);
    dialogo.addEventListener("close", () => dialogo.remove());
    document.body.append(dialogo);
    dialogo.showModal();
  };
  const mostrarDiff = (archivo: EntradaGit, preparado: boolean, texto: string) => {
    const fragmentos = texto.split(/(?=^@@ )/m);
    if (fragmentos.length < 2) {
      mostrarTexto(`Diferencia · ${archivo.ruta}`, texto || "No hay diferencias de texto; puede ser un archivo nuevo o binario.");
      return;
    }
    const dialogo = elemento("dialog", "git-dialogo");
    const cabecera = elemento("div", "git-dialogo-cabecera");
    cabecera.append(elemento("strong", "", `${preparado ? "Preparado" : "Cambios"} · ${archivo.ruta}`), boton("Cerrar", "Cerrar", () => dialogo.close()));
    const cuerpo = elemento("div", "git-diff-contenido");
    cuerpo.append(elemento("pre", "git-diff", fragmentos[0]));
    fragmentos.slice(1).forEach((fragmento, indice) => {
      const bloque = elemento("section", "git-fragmento");
      const aplicar = boton(preparado ? "Retirar fragmento" : "Preparar fragmento", "Aplicar solo este fragmento al área de preparación", () => void (async () => {
        if (!(await confirmarArchivos(archivo.ruta))) return;
        const salida = await ejecutar(preparado ? "retirar_fragmento" : "preparar_fragmento", archivo.ruta, indice, texto);
        if (salida !== null) dialogo.close();
      })());
      bloque.append(aplicar, elemento("pre", "git-diff", fragmento));
      cuerpo.append(bloque);
    });
    dialogo.append(cabecera, cuerpo);
    dialogo.addEventListener("close", () => dialogo.remove());
    document.body.append(dialogo);
    dialogo.showModal();
  };
  const refrescar = async () => {
    const carpeta = carpetaActual();
    const id = ++secuencia;
    if (!carpeta) {
      estado = null;
      dibujar();
      alGit?.(null);
      return;
    }
    try {
      const nuevo = await invoke<EstadoGit>("git_estado", { carpeta });
      if (id !== secuencia || carpeta !== carpetaActual()) return;
      estado = nuevo;
      dibujar();
      alGit?.(nuevo);
    } catch (error) {
      if (id !== secuencia || carpeta !== carpetaActual()) return;
      estado = null;
      dibujar(`Git no está disponible en esta carpeta: ${error}`);
      alGit?.(null);
    }
  };
  const ejecutar = async (accion: string, argumento?: string, fragmento?: number, version?: string): Promise<string | null> => {
    const carpeta = carpetaActual();
    if (!carpeta || ocupado) return null;
    ocupado = true;
    dibujar();
    try {
      const salida = await invoke<string>("git_accion", { carpeta, accion, argumento: argumento ?? null, fragmento: fragmento ?? null, version: version ?? null });
      if (carpeta !== carpetaActual()) return null;
      alEstado(`Git: ${accion.replaceAll("_", " ")} completado`);
      return salida;
    } catch (error) {
      alEstado(`error de Git: ${error}`);
      return null;
    } finally {
      ocupado = false;
      await refrescar();
    }
  };
  const ejecutarArchivo = async (accion: string, archivo: EntradaGit) => {
    if (!(await confirmarArchivos(archivo.ruta))) return;
    await ejecutar(accion, archivo.ruta);
  };
  const dibujar = (error?: string) => {
    contenedor.replaceChildren();
    const carpeta = carpetaActual();
    if (!carpeta) {
      contenedor.append(elemento("p", "git-vacio", "Abre una carpeta para usar Git."));
      return;
    }
    if (!estado) {
      contenedor.append(elemento("p", error ? "git-error" : "git-vacio", error ?? "Cargando Git…"));
      contenedor.append(boton("Reintentar", "Actualizar estado de Git", () => void refrescar()));
      return;
    }
    const resumen = elemento("div", "git-resumen");
    resumen.append(elemento("strong", "git-rama", `⑂ ${estado.rama}`));
    resumen.append(boton("↻", "Actualizar estado", () => void refrescar()));
    contenedor.append(resumen);

    const controles = elemento("div", "git-controles");
    controles.append(
      boton("Ramas", "Cambiar o crear una rama", () => void abrirRamas()),
      boton("Historial", "Ver últimos commits", () => void (async () => {
        const salida = await ejecutar("historial");
        if (salida !== null) mostrarTexto("Historial", salida);
      })()),
      boton("Pull", "Traer cambios sin crear merges automáticos", () => void (async () => {
        if (await confirmarArchivos(null)) await ejecutar("pull");
      })()),
      boton("Push", "Enviar commits al remoto configurado", () => void ejecutar("push")),
    );
    contenedor.append(controles);
    const mensaje = elemento("textarea", "git-mensaje");
    mensaje.placeholder = "Mensaje del commit";
    mensaje.setAttribute("aria-label", "Mensaje del commit");
    mensaje.value = borrador;
    mensaje.disabled = ocupado;
    mensaje.oninput = () => { borrador = mensaje.value; };
    const commit = boton("Crear commit", "Confirmar los cambios preparados en disco", () => void (async () => {
      if (!borrador.trim()) { alEstado("error de Git: escribe un mensaje de commit"); return; }
      const salida = await ejecutar("commit", borrador);
      if (salida !== null) { borrador = ""; dibujar(); }
    })());
    commit.classList.add("git-primario");
    contenedor.append(mensaje, commit, elemento("div", "git-subtitulo", `CAMBIOS · ${estado.archivos.length}`));
    if (!estado.archivos.length) contenedor.append(elemento("p", "git-vacio", "No hay cambios pendientes."));
    for (const archivo of estado.archivos) {
      const fila = elemento("div", "git-archivo");
      const info = elemento("div", "git-archivo-info");
      info.append(elemento("span", "git-codigo", `${archivo.indice}${archivo.trabajo}`));
      const nombre = boton(archivo.ruta, archivo.origen ? `Antes: ${archivo.origen}` : archivo.ruta, () => {
        if (estado) alAbrir(`${estado.raiz}/${archivo.ruta}`);
      });
      nombre.classList.add("git-nombre");
      info.append(nombre);
      const acciones = elemento("div", "git-archivo-acciones");
      if (archivo.trabajo !== " " || archivo.indice === "?") {
        acciones.append(boton("+", "Preparar archivo en disco", () => void ejecutarArchivo("preparar", archivo)));
        acciones.append(boton("Δ", "Ver cambios pendientes", () => void (async () => {
          const diff = await ejecutar("diff", archivo.ruta);
          if (diff !== null) mostrarDiff(archivo, false, diff);
        })()));
      }
      if (archivo.indice !== " " && archivo.indice !== "?") {
        acciones.append(boton("−", "Retirar del área de preparación", () => void ejecutarArchivo("retirar", archivo)));
        acciones.append(boton("Δ+", "Ver cambios preparados", () => void (async () => {
          const diff = await ejecutar("diff_preparado", archivo.ruta);
          if (diff !== null) mostrarDiff(archivo, true, diff);
        })()));
      }
      fila.append(info, acciones);
      contenedor.append(fila);
    }
  };
  async function abrirRamas(): Promise<void> {
    const salida = await ejecutar("ramas");
    if (salida === null) return;
    let ramas: string[];
    try { ramas = JSON.parse(salida) as string[]; }
    catch { alEstado("error de Git: no se pudo leer la lista de ramas"); return; }
    const dialogo = elemento("dialog", "git-dialogo git-dialogo-pequeno");
    const cabecera = elemento("div", "git-dialogo-cabecera");
    cabecera.append(elemento("strong", "", "Ramas"), boton("Cerrar", "Cerrar", () => dialogo.close()));
    const lista = elemento("div", "git-lista-ramas");
    for (const rama of ramas) {
      lista.append(boton(rama, `Cambiar a ${rama}`, () => void (async () => {
        if (!(await confirmarArchivos(null))) return;
        const resultado = await ejecutar("cambiar_rama", rama);
        if (resultado !== null) dialogo.close();
      })()));
    }
    const nombre = elemento("input", "git-nueva-rama");
    nombre.placeholder = "Nombre de la nueva rama";
    nombre.setAttribute("aria-label", "Nombre de la nueva rama");
    const crear = boton("Crear y cambiar", "Crear una rama", () => void (async () => {
      if (!nombre.value.trim()) { alEstado("error de Git: escribe el nombre de la rama"); return; }
      if (!(await confirmarArchivos(null))) return;
      const resultado = await ejecutar("crear_rama", nombre.value.trim());
      if (resultado !== null) dialogo.close();
    })());
    dialogo.append(cabecera, lista, nombre, crear);
    dialogo.addEventListener("close", () => dialogo.remove());
    document.body.append(dialogo);
    dialogo.showModal();
  }
  dibujar();
  return refrescar;
}
