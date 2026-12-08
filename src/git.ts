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
  const icono = (href: string): SVGSVGElement => {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "icono");
    svg.setAttribute("aria-hidden", "true");
    const uso = document.createElementNS("http://www.w3.org/2000/svg", "use");
    uso.setAttribute("href", href);
    svg.append(uso);
    return svg;
  };
  const boton = (texto: string, titulo: string, alPulsar: () => void, href?: string) => {
    const nodo = elemento("button", "git-boton", "");
    nodo.type = "button";
    nodo.title = titulo;
    nodo.setAttribute("aria-label", titulo);
    if (href) nodo.append(icono(href));
    if (texto) {
      const etiqueta = document.createElement("span");
      etiqueta.textContent = texto;
      nodo.append(etiqueta);
    }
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
    resumen.append(boton("", "Actualizar estado", () => void refrescar(), "#i-refresh"));
    contenedor.append(resumen);

    const controles = elemento("div", "git-controles");
    controles.append(
      boton("Ramas", "Cambiar o crear una rama", () => void abrirRamas(), "#i-git"),
      boton("Historial", "Ver últimos commits", () => void (async () => {
        const salida = await ejecutar("historial");
        if (salida !== null) mostrarTexto("Historial", salida);
      })(), "#i-historial"),
      boton("Pull", "Traer cambios sin crear merges automáticos", () => void (async () => {
        if (await confirmarArchivos(null)) await ejecutar("pull");
      })(), "#i-descargar"),
      boton("Push", "Enviar commits al remoto configurado", () => void ejecutar("push"), "#i-subir"),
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
    contenedor.append(mensaje, commit);
    if (!estado.archivos.length) {
      contenedor.append(elemento("p", "git-vacio", "No hay cambios pendientes."));
      return;
    }
    const preparados = estado.archivos.filter((a) => a.indice !== " " && a.indice !== "?");
    const pendientes = estado.archivos.filter((a) => a.trabajo !== " " && !(a.indice === "?" && a.trabajo === "?"));
    const nuevos = estado.archivos.filter((a) => a.indice === "?" && a.trabajo === "?");
    // Insignia de estado con el color del margen del editor y del explorador.
    const chipDe = (archivo: EntradaGit): { letra: string; clase: string } => {
      if (archivo.indice === "?" && archivo.trabajo === "?") return { letra: "U", clase: "nuevo" };
      if (`${archivo.indice}${archivo.trabajo}`.includes("U")) return { letra: "!", clase: "conflicto" };
      if (archivo.indice === "A" || archivo.trabajo === "A") return { letra: "A", clase: "nuevo" };
      if (archivo.indice === "D" || archivo.trabajo === "D") return { letra: "D", clase: "borrado" };
      if ("RC".includes(archivo.indice) || "RC".includes(archivo.trabajo)) return { letra: "R", clase: "renombrado" };
      return { letra: "M", clase: "mod" };
    };
    const accion = (href: string, titulo: string, alPulsar: () => void): HTMLButtonElement => {
      const n = elemento("button", "git-accion");
      n.type = "button";
      n.title = titulo;
      n.setAttribute("aria-label", titulo);
      n.innerHTML = `<svg class="icono" aria-hidden="true"><use href="${href}"></use></svg>`;
      n.onclick = alPulsar;
      return n;
    };
    const fila = (archivo: EntradaGit, botones: HTMLButtonElement[]): void => {
      const nodo = elemento("div", "git-archivo");
      const chip = chipDe(archivo);
      const marca = elemento("span", `git-chip ${chip.clase}`);
      marca.textContent = chip.letra;
      const partes = archivo.ruta.split("/");
      const base = partes.pop() ?? archivo.ruta;
      const dir = partes.join("/");
      const nombre = elemento("button", "git-nombre");
      nombre.type = "button";
      nombre.title = archivo.origen ? `${archivo.origen} → ${archivo.ruta}` : archivo.ruta;
      nombre.setAttribute("aria-label", `Abrir ${archivo.ruta}`);
      const titulo = elemento("span", "git-archivo-nombre");
      titulo.textContent = base;
      nombre.append(titulo);
      const detalle = dir || (archivo.origen ? `antes: ${archivo.origen}` : "");
      if (detalle) {
        const sub = elemento("span", "git-archivo-dir");
        sub.textContent = detalle;
        nombre.append(sub);
      }
      nombre.onclick = () => {
        if (estado) alAbrir(`${estado.raiz}/${archivo.ruta}`);
      };
      const acciones = elemento("div", "git-archivo-acciones");
      acciones.append(...botones);
      nodo.append(marca, nombre, acciones);
      contenedor.append(nodo);
    };
    const grupo = (titulo: string, lista: EntradaGit[], botones: (a: EntradaGit) => HTMLButtonElement[]): void => {
      if (!lista.length) return;
      contenedor.append(elemento("div", "git-subtitulo", `${titulo} · ${lista.length}`));
      for (const archivo of lista) fila(archivo, botones(archivo));
    };
    grupo("Preparados", preparados, (archivo) => [
      accion("#i-min", "Retirar del área de preparación", () => void ejecutarArchivo("retirar", archivo)),
      accion("#i-code", "Ver cambios preparados", () => void (async () => {
        const diff = await ejecutar("diff_preparado", archivo.ruta);
        if (diff !== null) mostrarDiff(archivo, true, diff);
      })()),
    ]);
    grupo("Cambios", pendientes, (archivo) => [
      accion("#i-plus", "Preparar archivo en disco", () => void ejecutarArchivo("preparar", archivo)),
      accion("#i-code", "Ver cambios pendientes", () => void (async () => {
        const diff = await ejecutar("diff", archivo.ruta);
        if (diff !== null) mostrarDiff(archivo, false, diff);
      })()),
    ]);
    grupo("Nuevos", nuevos, (archivo) => [
      accion("#i-plus", "Añadir archivo al repositorio", () => void ejecutarArchivo("preparar", archivo)),
    ]);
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

interface RamaDetallada { nombre: string; autor: string; fecha: number; asunto: string }
interface GuardadoStash { indice: number; autor: string; fecha: number; mensaje: string }

/** "hace 7 horas", "ayer", "hace 3 días"… a partir de un instante Unix. */
function haceTiempo(fecha: number): string {
  const segundos = Math.max(0, Math.floor(Date.now() / 1000) - fecha);
  if (segundos < 60) return "ahora mismo";
  const minutos = Math.floor(segundos / 60);
  if (minutos < 60) return `hace ${minutos} min`;
  const horas = Math.floor(minutos / 60);
  if (horas < 24) return `hace ${horas} h`;
  const dias = Math.floor(horas / 24);
  if (dias === 1) return "ayer";
  if (dias < 7) return `hace ${dias} días`;
  const semanas = Math.floor(dias / 7);
  if (semanas < 5) return `hace ${semanas} sem`;
  const meses = Math.floor(dias / 30);
  if (meses < 12) return `hace ${meses} meses`;
  return `hace ${Math.floor(dias / 365)} años`;
}

/**
 * Selector de ramas estilo Zed bajo la barra de título: pestañas
 * Branches/Stashes, filtro que también crea, filas con autor, tiempo
 * y último commit, y navegación con flechas + Enter.
 */
export function crearMenuRamas(
  boton: HTMLButtonElement,
  menu: HTMLElement,
  entrada: HTMLInputElement,
  lista: HTMLElement,
  carpetaActual: () => string | null,
  ramaActual: () => string | null,
  alEstado: (mensaje: string) => void,
  confirmarArchivos: () => Promise<boolean>,
  alCambiar: () => Promise<void>,
): void {
  const tabRamas = menu.querySelector("#tab-ramas") as HTMLButtonElement;
  const tabGuardados = menu.querySelector("#tab-guardados") as HTMLButtonElement;
  const titulo = menu.querySelector("#titulo-ramas") as HTMLElement;
  let modo: "ramas" | "guardados" = "ramas";
  let ramas: RamaDetallada[] = [];
  let guardados: GuardadoStash[] = [];
  let visibles: HTMLButtonElement[] = [];
  let foco = 0;

  const cerrar = (): void => {
    menu.hidden = true;
    boton.setAttribute("aria-expanded", "false");
  };

  const invocarGit = async (accion: string, argumento: string | null): Promise<string> => {
    const carpeta = carpetaActual();
    if (!carpeta) throw new Error("sin carpeta");
    return await invoke<string>("git_accion", {
      carpeta, accion, argumento, fragmento: null, version: null,
    });
  };

  const fila = (nombre: string, detalle: string, tituloFila: string, icono: string, extra = ""): HTMLButtonElement => {
    const opcion = document.createElement("button");
    opcion.type = "button";
    opcion.className = `menu-opcion${extra}`;
    opcion.title = tituloFila;
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "icono");
    svg.setAttribute("aria-hidden", "true");
    const uso = document.createElementNS("http://www.w3.org/2000/svg", "use");
    uso.setAttribute("href", icono);
    svg.append(uso);
    const texto = document.createElement("span");
    texto.className = "rama-texto";
    const lineaNombre = document.createElement("span");
    lineaNombre.className = "rama-nombre";
    lineaNombre.textContent = nombre;
    texto.append(lineaNombre);
    if (detalle) {
      const lineaDetalle = document.createElement("span");
      lineaDetalle.className = "rama-detalle";
      lineaDetalle.textContent = detalle;
      texto.append(lineaDetalle);
    }
    opcion.append(svg, texto);
    return opcion;
  };

  const marcarFoco = (): void => {
    visibles.forEach((opcion, indice) => opcion.classList.toggle("foco", indice === foco));
    visibles[foco]?.scrollIntoView({ block: "nearest" });
  };

  const dibujar = (): void => {
    const filtro = entrada.value.trim().toLowerCase();
    lista.replaceChildren();
    visibles = [];
    foco = 0;
    const agregar = (opcion: HTMLButtonElement, alElegir: () => void): void => {
      opcion.setAttribute("role", "option");
      opcion.onclick = (evento) => {
        evento.stopPropagation();
        alElegir();
      };
      lista.append(opcion);
      visibles.push(opcion);
    };
    if (modo === "ramas") {
      titulo.textContent = "Ramas locales";
      const actual = ramaActual();
      const textoCrear = entrada.value.trim();
      const existe = ramas.some((rama) => rama.nombre === textoCrear);
      if (textoCrear && !existe) {
        agregar(
          fila(`Crear rama «${textoCrear}»`, "Desde la rama actual", `Crear ${textoCrear} y cambiar a ella`, "#i-plus"),
          () => void cambiarA(textoCrear, true),
        );
      }
      const coincidentes = ramas.filter((rama) =>
        !filtro || rama.nombre.toLowerCase().includes(filtro) || rama.asunto.toLowerCase().includes(filtro));
      if (!coincidentes.length && !(textoCrear && !existe)) {
        lista.append(aviso("Sin ramas que coincidan."));
      }
      for (const rama of coincidentes) {
        const esActual = rama.nombre === actual;
        const detalle = [rama.autor, haceTiempo(rama.fecha), rama.asunto].filter(Boolean).join(" · ");
        agregar(
          fila(rama.nombre, detalle, esActual ? `Rama actual: ${rama.nombre}` : `Cambiar a ${rama.nombre}`, "#i-git", esActual ? " activa" : ""),
          () => {
            if (esActual) cerrar();
            else void cambiarA(rama.nombre, false);
          },
        );
      }
    } else {
      titulo.textContent = "Guardados";
      const coincidentes = guardados.filter((guardado) =>
        !filtro || guardado.mensaje.toLowerCase().includes(filtro) || guardado.autor.toLowerCase().includes(filtro));
      if (!coincidentes.length) lista.append(aviso("Sin guardados todavía."));
      for (const guardado of coincidentes) {
        const detalle = [guardado.autor, haceTiempo(guardado.fecha)].filter(Boolean).join(" · ");
        agregar(
          fila(`stash@{${guardado.indice}} ${guardado.mensaje}`, detalle, `Aplicar guardado ${guardado.indice}`, "#i-git"),
          () => void aplicarGuardado(guardado.indice),
        );
      }
    }
    marcarFoco();
  };

  const aviso = (texto: string): HTMLElement => {
    const vacio = document.createElement("p");
    vacio.className = "git-vacio";
    vacio.textContent = texto;
    return vacio;
  };

  const cambiarA = async (rama: string, nueva: boolean): Promise<void> => {
    if (!rama) {
      alEstado("error de Git: escribe el nombre de la rama");
      return;
    }
    if (!(await confirmarArchivos())) return;
    try {
      await invocarGit(nueva ? "crear_rama" : "cambiar_rama", rama);
      alEstado(nueva ? `rama creada: ${rama}` : `rama actual: ${rama}`);
      cerrar();
      await alCambiar();
    } catch (error) {
      alEstado(`error de Git: ${error}`);
    }
  };

  const aplicarGuardado = async (indice: number): Promise<void> => {
    if (!(await confirmarArchivos())) return;
    try {
      await invocarGit("stash_aplicar", String(indice));
      alEstado(`guardado aplicado: stash@{${indice}}`);
      cerrar();
      await alCambiar();
    } catch (error) {
      alEstado(`error de Git: ${error}`);
    }
  };

  const cargar = async (): Promise<void> => {
    if (!carpetaActual()) {
      alEstado("abre una carpeta con Git para ver sus ramas");
      return;
    }
    try {
      if (modo === "ramas") {
        ramas = JSON.parse(await invocarGit("ramas_detalle", null)) as RamaDetallada[];
      } else {
        guardados = JSON.parse(await invocarGit("stash_lista", null)) as GuardadoStash[];
      }
    } catch {
      alEstado("error de Git: no se pudo leer la lista");
      return;
    }
    dibujar();
  };

  const fijarModo = (siguiente: "ramas" | "guardados"): void => {
    modo = siguiente;
    for (const [tab, activo] of [[tabRamas, modo === "ramas"], [tabGuardados, modo === "guardados"]] as const) {
      tab.classList.toggle("activa", activo);
      tab.setAttribute("aria-selected", String(activo));
    }
    entrada.placeholder = modo === "ramas"
      ? "Cambiar o escribir para crear una rama…"
      : "Filtrar guardados…";
    entrada.value = "";
    entrada.focus();
    void cargar();
  };

  const abrir = async (): Promise<void> => {
    if (!carpetaActual()) {
      alEstado("abre una carpeta con Git para ver sus ramas");
      return;
    }
    entrada.value = "";
    menu.hidden = false;
    boton.setAttribute("aria-expanded", "true");
    entrada.focus();
    await cargar();
  };

  boton.onclick = (evento) => {
    evento.stopPropagation();
    if (menu.hidden) void abrir();
    else cerrar();
  };
  tabRamas.onclick = (evento) => {
    evento.stopPropagation();
    if (modo !== "ramas") fijarModo("ramas");
    else entrada.focus();
  };
  tabGuardados.onclick = (evento) => {
    evento.stopPropagation();
    if (modo !== "guardados") fijarModo("guardados");
    else entrada.focus();
  };
  entrada.oninput = () => dibujar();
  entrada.onkeydown = (evento) => {
    if (evento.key === "ArrowDown" || evento.key === "ArrowUp") {
      evento.preventDefault();
      if (!visibles.length) return;
      foco = (foco + (evento.key === "ArrowDown" ? 1 : visibles.length - 1)) % visibles.length;
      marcarFoco();
    } else if (evento.key === "Enter") {
      evento.preventDefault();
      visibles[foco]?.click();
    } else if (evento.key === "Escape") {
      evento.stopPropagation();
      cerrar();
      boton.focus();
    }
  };
  document.addEventListener("click", (evento) => {
    if (!menu.hidden && !menu.contains(evento.target as Node) && !boton.contains(evento.target as Node)) cerrar();
  });
  document.addEventListener("keydown", (evento) => {
    if (evento.key !== "Escape" || menu.hidden) return;
    cerrar();
    boton.focus();
  });
}
