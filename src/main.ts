/** dazt-editor: arranque, pestañas, atajos y cableado de paneles. */

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ask, message, open, save } from "@tauri-apps/plugin-dialog";
import {
  buscarEnArchivo,
  cerrarDivision,
  contenidoTab,
  crearEditor,
  crearModelo,
  detectarLenguaje,
  descartarModelo,
  dividirEditor,
  enfocarPrincipal,
  fijarContenido,
  fijarLenguaje,
  mostrarTab,
  irAUbicacion,
  modeloTab,
  reemplazarEnVistas,
  vistasDe,
} from "./editor";
import { analizarDiff, mostrarGutter, ocultarGutter } from "./gutter";
import { dibujarArbol, type Entrada } from "./explorador";
import { mostrarMenuContextual, pedirTexto, type ItemMenu } from "./menu-contextual";
import { esTemaVisual } from "./temas";
import { iniciarAjustes } from "./ajustes";
import { fijarTemaIconos, iniciarIconos, temaIconosActual } from "./iconos";
import { crearMenuRamas, crearPanelGit, type EstadoGit } from "./git";
import { crearPanelBusqueda } from "./busqueda";
import { abrirSelector } from "./abrir-rapido";
import { abrirPaleta } from "./paleta";
import { crearGestorLsp } from "./lsp";
import { abrirExtensiones } from "./extensiones";
import { dibujarPestanas } from "./pestanas";
import { estadoInicial, nuevoId, tabActual, tituloTab, type Estado, type Tab } from "./estado";
import {
  cerrarPestanaTerminal,
  configurarTerminal,
  enfocarTerminal,
  iniciarPestanaTerminal,
  limpiarTerminal,
  redimensionarTerminal,
  reiniciarTerminal,
} from "./terminal";
import { iniciarTemas } from "./temas";
import { leerSesion, type Sesion } from "./sesion";
import { crearRespaldo } from "./respaldo";
import { crearVigilancia } from "./vigilancia";

const estado: Estado = estadoInicial();
const expandidos = new Set<string>();
let terminalAbierta = false;
let cerrando = false;
let gitVisible = false;
let refrescarGit: () => Promise<void> = async () => {};
let actualizarBusqueda = () => {};

const $ = (id: string) => document.getElementById(id)!;

function ponerEstado(msg: string): void {
  $("estado").textContent = msg;
  $("barra-estado").classList.toggle("error", msg.startsWith("error"));
}

function estaModificada(tab: Tab): boolean {
  return (contenidoTab(tab.id) ?? tab.guardado) !== tab.guardado;
}

function nombreBase(ruta: string): string {
  return ruta.split(/[\\/]/).filter((parte) => parte.length > 0).pop() ?? ruta;
}

let ramaGit: string | null = null;
let raizGit: string | null = null;
let secuenciaGutter = 0;
let temporizadorGutter: number | undefined;

function actualizarBarraTitulo(git: EstadoGit | null): void {
  const carpeta = $("proyecto-carpeta");
  const detalle = $("proyecto-git");
  if (!estado.carpeta) {
    carpeta.textContent = "Sin carpeta";
    detalle.hidden = true;
    ramaGit = null;
    return;
  }
  carpeta.textContent = nombreBase(estado.carpeta);
  if (!git) {
    detalle.hidden = true;
    ramaGit = null;
    return;
  }
  const worktree = nombreBase(git.raiz);
  detalle.hidden = false;
  ramaGit = git.rama;
  detalle.textContent = worktree === carpeta.textContent ? `⑂ ${git.rama}` : `${worktree} ⑂ ${git.rama}`;
}

function iniciarBarraTitulo(): void {
  const ventana = getCurrentWindow();
  const esMac = navigator.userAgent.includes("Mac");
  if (esMac) document.querySelector(".controles-ventana")?.classList.add("mac");
  const iconoAmpliar = esMac ? "#i-mas" : "#i-max";
  const ejecutarVentana = (accion: () => Promise<void>): void => {
    void accion().catch((error: unknown) => ponerEstado(`error de ventana: ${error}`));
  };
  $("btn-cerrar").onclick = () => ejecutarVentana(() => ventana.close());
  $("btn-minimizar").onclick = () => ejecutarVentana(() => ventana.minimize());
  const botonMaximizar = $("btn-maximizar");
  const iconoMaximizar = botonMaximizar.querySelector("use")!;
  const refrescarMaximizar = async (): Promise<void> => {
    const maximizada = await ventana.isMaximized();
    iconoMaximizar.setAttribute("href", maximizada ? "#i-restaurar" : iconoAmpliar);
    botonMaximizar.title = maximizada ? "Restaurar" : "Maximizar";
    botonMaximizar.setAttribute("aria-label", botonMaximizar.title);
  };
  botonMaximizar.onclick = () => ejecutarVentana(async () => {
    await ventana.toggleMaximize();
    await refrescarMaximizar();
  });
  let ultimoClicBarra = 0;
  let ultimoClicX = 0;
  let ultimoClicY = 0;
  $("barra-superior").addEventListener("mousedown", (evento) => {
    if (evento.button !== 0) return;
    if ((evento.target as HTMLElement).closest("button, input, textarea")) return;
    const ahora = Date.now();
    const cerca = Math.abs(evento.clientX - ultimoClicX) < 6 && Math.abs(evento.clientY - ultimoClicY) < 6;
    if (ahora - ultimoClicBarra < 400 && cerca) {
      ultimoClicBarra = 0;
      ejecutarVentana(async () => {
        await ventana.toggleMaximize();
        await refrescarMaximizar();
      });
    } else {
      ultimoClicBarra = ahora;
      ultimoClicX = evento.clientX;
      ultimoClicY = evento.clientY;
    }
  });
  void refrescarMaximizar().catch((error: unknown) => ponerEstado(`error de ventana: ${error}`));
}

const respaldo = crearRespaldo(estado, ponerEstado);
const lsp = crearGestorLsp(() => estado.carpeta, ponerEstado, async (ruta, linea, columna) => {
  if (await abrirRuta(ruta)) irAUbicacion(linea, columna);
});

function refrescarPestanas(): void {
  dibujarPestanas(estado, estaModificada,
    (indice) => void cerrarTab(indice).catch((error: unknown) => ponerEstado(`error al cerrar: ${error}`)),
    (indice) => { estado.actual = indice; mostrarTab(estado, tabActual(estado).guardado); refrescarPestanas(); },
  );
  const tab = tabActual(estado);
  const lenguaje = tab.ruta ? detectarLenguaje(tab.ruta) : "plaintext";
  const etiqueta = lenguaje === "plaintext" ? "texto plano" : lenguaje;
  $("lenguaje").textContent = etiqueta;
  $("contexto-lenguaje").textContent = etiqueta;
  $("archivo-actual").textContent = tituloTab(tab, false);
  respaldo.programar();
  refrescarGutter();
}

/** Ruta del tab relativa a la raíz Git, en formato POSIX, o `null` si no aplica. */
function relativaGit(raiz: string, ruta: string): string | null {
  const normalizada = raiz.replaceAll("\\", "/").replace(/\/+$/, "");
  const absoluta = ruta.replaceAll("\\", "/");
  return absoluta.startsWith(`${normalizada}/`) ? absoluta.slice(normalizada.length + 1) : null;
}

/** Recalcula el margen Git con antirrebote: cada tecla solo oculta, el IPC espera. */
function refrescarGutter(): void {
  window.clearTimeout(temporizadorGutter);
  temporizadorGutter = window.setTimeout(() => void refrescarGutterAhora(), 250);
}

async function refrescarGutterAhora(): Promise<void> {
  const tab = tabActual(estado);
  const id = ++secuenciaGutter;
  const modelo = tab.ruta ? modeloTab(tab.id) : null;
  // Sin archivo, sin repo o con ediciones pendientes no hay nada que pintar.
  if (!modelo || !tab.ruta || !estado.carpeta || !raizGit) {
    if (modelo) ocultarGutter(vistasDe(modelo), modelo);
    return;
  }
  if (estaModificada(tab)) {
    ocultarGutter(vistasDe(modelo), modelo);
    return;
  }
  const relativa = relativaGit(raizGit, tab.ruta);
  if (!relativa) {
    ocultarGutter(vistasDe(modelo), modelo);
    return;
  }
  try {
    // `diff_gutter` es una acción de `git_accion`, no un comando propio.
    const diff = await invoke<string>("git_accion", {
      carpeta: estado.carpeta,
      accion: "diff_gutter",
      argumento: relativa,
      fragmento: null,
      version: null,
    });
    const actual = estado.tabs.find((otra) => otra.id === tab.id);
    if (id !== secuenciaGutter || !actual || actual.ruta !== tab.ruta ||
      modelo.isDisposed() || modeloTab(tab.id) !== modelo || estaModificada(actual)) return;
    mostrarGutter(vistasDe(modelo), modelo, analizarDiff(diff));
  } catch (error) {
    // El margen es decorativo: no ensucia la barra, pero queda en consola.
    console.warn("margen Git no disponible:", error);
  }
}

async function abrirRuta(ruta: string): Promise<boolean> {
  const ya = estado.tabs.findIndex((t) => t.ruta === ruta);
  if (ya >= 0) {
    estado.actual = ya;
    mostrarTab(estado, tabActual(estado).guardado);
  } else {
    try {
      const contenido = await invoke<string>("leer_archivo", { ruta });
      const tab = { id: nuevoId(), ruta, guardado: contenido };
      estado.tabs.push(tab);
      estado.actual = estado.tabs.length - 1;
      mostrarTab(estado, contenido);
      fijarContenido(tab.id, contenido);
      ponerEstado(`abierto: ${ruta}`);
    } catch (e) {
      ponerEstado(`error al abrir: ${e}`);
      return false;
    }
  }
  refrescarPestanas();
  return true;
}

function nuevoTab(): void {
  estado.tabs.push({ id: nuevoId(), ruta: null, guardado: "" });
  estado.actual = estado.tabs.length - 1;
  mostrarTab(estado, "");
  refrescarPestanas();
  ponerEstado("nuevo archivo");
}

async function confirmarCierre(tab: Tab): Promise<"continuar" | "descartar" | "cancelar"> {
  if (!estaModificada(tab)) return "continuar";
  const respuesta = await message(`¿Guardar los cambios de ${tituloTab(tab, false)}?`, {
    title: "Cambios sin guardar",
    kind: "warning",
    buttons: { yes: "Guardar", no: "Descartar", cancel: "Cancelar" },
  });
  if (respuesta === "Descartar") return "descartar";
  if (respuesta !== "Guardar") return "cancelar";
  return await guardarTab(tab, false) ? "continuar" : "cancelar";
}

async function cerrarTab(i: number): Promise<void> {
  const tabCerrada = estado.tabs[i];
  if (!tabCerrada || await confirmarCierre(tabCerrada) === "cancelar") return;
  const indice = estado.tabs.indexOf(tabCerrada);
  if (indice < 0) return;
  vigilancia.olvidar(tabCerrada.id);
  if (estado.tabs.length > 1) {
    estado.tabs.splice(indice, 1);
    if (indice < estado.actual) estado.actual -= 1;
    else if (indice === estado.actual) estado.actual = Math.min(indice, estado.tabs.length - 1);
  } else {
    estado.tabs[0] = { id: nuevoId(), ruta: null, guardado: "" };
    estado.actual = 0;
  }
  const tab = tabActual(estado);
  reemplazarEnVistas(tabCerrada.id, tab.id, tab.ruta, tab.guardado);
  descartarModelo(tabCerrada.id);
  mostrarTab(estado, tab.guardado);
  refrescarPestanas();
  ponerEstado("pestaña cerrada");
}

async function guardarTab(tab: Tab, como: boolean): Promise<boolean> {
  const contenido = contenidoTab(tab.id);
  if (contenido === null) return false;
  const ruta = como || !tab.ruta ? await save({ defaultPath: tab.ruta ?? undefined }) : tab.ruta;
  if (!ruta) return false;
  if (estado.tabs.some((otra) => otra !== tab && otra.ruta === ruta)) {
    ponerEstado("error al guardar: el archivo ya está abierto en otra pestaña");
    return false;
  }
  try {
    const disco = await invoke<string | null>("leer_archivo_opcional", { ruta });
    if (ruta === tab.ruta) {
      if (disco !== tab.guardado) {
        const sobrescribir = await ask(`El archivo ${tituloTab(tab, false)} ${disco === null ? "ya no existe" : "cambió en disco"}. ¿Guardar la versión del editor?`, {
          title: "Cambios externos",
          kind: "warning",
          okLabel: "Sobrescribir",
          cancelLabel: "Cancelar",
        });
        if (!sobrescribir) return false;
      }
    }
    await invoke("escribir_archivo", { ruta, contenido, esperado: disco });
    tab.ruta = ruta;
    tab.guardado = contenido;
    vigilancia.olvidar(tab.id);
    fijarLenguaje(tab.id, ruta);
    ponerEstado(`guardado: ${ruta}`);
  } catch (e) {
    ponerEstado(`error al guardar: ${e}`);
    return false;
  }
  refrescarPestanas();
  return !estaModificada(tab);
}

async function guardarActual(): Promise<void> {
  await guardarTab(tabActual(estado), false);
}

async function guardarComo(): Promise<void> {
  await guardarTab(tabActual(estado), true);
}

async function abrirArchivo(): Promise<void> {
  const ruta = await open({ multiple: false, directory: false });
  if (typeof ruta === "string") await abrirRuta(ruta);
}

async function abrirCarpeta(): Promise<void> {
  const ruta = await open({ multiple: false, directory: true });
  if (typeof ruta !== "string") return;
  if (estado.carpeta !== ruta) await lsp.detenerTodo();
  estado.carpeta = ruta;
  expandidos.clear();
  expandidos.add(ruta);
  ponerEstado(`carpeta: ${ruta}`);
  refrescarExplorador();
  actualizarBusqueda();
  respaldo.programar();
  await refrescarGit();
}

function refrescarExplorador(): void {
  const arbol = $("arbol");
  if (!estado.carpeta) {
    arbol.innerHTML = '<div class="explorador-vacio"><span class="vacio-icono"><svg class="icono" aria-hidden="true"><use href="#i-folder"></use></svg></span><strong>Sin carpeta abierta</strong><p>Abre una carpeta para explorar tus archivos.</p><button class="boton-secundario" id="btn-abrir-carpeta-vacio"><svg class="icono" aria-hidden="true"><use href="#i-plus"></use></svg>Abrir carpeta</button></div>';
    $("btn-abrir-carpeta-vacio").onclick = () => void abrirCarpeta();
    return;
  }
  dibujarArbol(arbol, estado.carpeta, expandidos, (ruta) => void abrirRuta(ruta), refrescarExplorador, (x, y, entrada) => abrirMenuNodo(x, y, entrada));
}

/** Comprueba si `ruta` cuelga de `dir` (con separadores de cualquier SO). */
function esSubruta(ruta: string, dir: string): boolean {
  const normalizada = dir.replaceAll("\\", "/").replace(/\/+$/, "");
  return ruta.replaceAll("\\", "/").startsWith(`${normalizada}/`);
}

/** Menú de clic derecho sobre un archivo o carpeta del explorador. */
function abrirMenuNodo(x: number, y: number, entrada: Entrada): void {
  const items: ItemMenu[] = [];
  if (!entrada.es_dir) {
    items.push({ etiqueta: "Abrir", icono: "#i-file", accion: () => void abrirRuta(entrada.ruta) });
  }
  items.push({
    etiqueta: "Mostrar en el sistema", icono: "#i-folder",
    accion: () => void (async () => {
      try {
        await invoke("revelar_archivo", { ruta: entrada.ruta });
      } catch (e) {
        ponerEstado(`error al mostrar en el sistema: ${e}`);
      }
    })(),
  });
  items.push({ separador: true });
  items.push({
    etiqueta: "Renombrar", icono: "#i-lapiz",
    accion: () => void renombrarNodo(entrada),
  });
  items.push({
    etiqueta: "Duplicar", icono: "#i-duplicar",
    accion: () => void (async () => {
      try {
        const destino = await invoke<string>("duplicar_archivo", { ruta: entrada.ruta });
        ponerEstado(`duplicado: ${destino}`);
      } catch (e) {
        ponerEstado(`error al duplicar: ${e}`);
        return;
      }
      refrescarExplorador();
      actualizarBusqueda();
      void refrescarGit();
    })(),
  });
  items.push({
    etiqueta: "Copiar ruta", icono: "#i-portapapeles",
    accion: () => void (async () => {
      try {
        await navigator.clipboard.writeText(entrada.ruta);
        ponerEstado("ruta copiada al portapapeles");
      } catch {
        ponerEstado("error al copiar la ruta");
      }
    })(),
  });
  items.push({ separador: true });
  items.push({
    etiqueta: "Eliminar", icono: "#i-close", peligro: true,
    accion: () => void eliminarNodo(entrada),
  });
  mostrarMenuContextual(x, y, items);
}

async function renombrarNodo(entrada: Entrada): Promise<void> {
  const actual = nombreBase(entrada.ruta);
  const nuevo = await pedirTexto(entrada.es_dir ? "Renombrar carpeta" : "Renombrar archivo", actual);
  if (!nuevo || nuevo === actual) return;
  let destino: string;
  try {
    destino = await invoke<string>("renombrar_archivo", { ruta: entrada.ruta, nuevo });
  } catch (e) {
    ponerEstado(`error al renombrar: ${e}`);
    return;
  }
  // Las pestañas y el árbol siguen a la ruta nueva.
  for (const tab of estado.tabs) {
    if (tab.ruta === entrada.ruta) {
      tab.ruta = destino;
      fijarLenguaje(tab.id, destino);
    } else if (tab.ruta && esSubruta(tab.ruta, entrada.ruta)) {
      tab.ruta = destino + tab.ruta.slice(entrada.ruta.length);
      fijarLenguaje(tab.id, tab.ruta);
    }
  }
  if (entrada.es_dir) {
    for (const ruta of [...expandidos]) {
      if (ruta === entrada.ruta || esSubruta(ruta, entrada.ruta)) {
        expandidos.delete(ruta);
        expandidos.add(destino + ruta.slice(entrada.ruta.length));
      }
    }
  }
  refrescarExplorador();
  refrescarPestanas();
  actualizarBusqueda();
  void refrescarGit();
  ponerEstado(`renombrado: ${destino}`);
}

async function eliminarNodo(entrada: Entrada): Promise<void> {
  const confirmado = await ask(`¿Eliminar ${nombreBase(entrada.ruta)} permanentemente?`, {
    title: "Eliminar", kind: "warning", okLabel: "Eliminar", cancelLabel: "Cancelar",
  });
  if (!confirmado) return;
  try {
    await invoke("eliminar_archivo", { ruta: entrada.ruta });
  } catch (e) {
    ponerEstado(`error al eliminar: ${e}`);
    return;
  }
  for (const tab of [...estado.tabs]) {
    if (tab.ruta && (tab.ruta === entrada.ruta || esSubruta(tab.ruta, entrada.ruta))) {
      const indice = estado.tabs.indexOf(tab);
      if (indice >= 0) await cerrarTab(indice);
    }
  }
  if (entrada.es_dir) {
    for (const ruta of [...expandidos]) {
      if (ruta === entrada.ruta || esSubruta(ruta, entrada.ruta)) expandidos.delete(ruta);
    }
  }
  refrescarExplorador();
  refrescarPestanas();
  actualizarBusqueda();
  void refrescarGit();
  ponerEstado(`eliminado: ${entrada.ruta}`);
}

const terminales = new Map<number, { vista: HTMLElement; boton: HTMLButtonElement }>();
let terminalActiva: number | null = null;
let secuenciaTerminal = 0;

function refrescarBotonBarra(): void {
  ($("btn-terminal-barra") as HTMLButtonElement).setAttribute(
    "aria-pressed",
    String(terminalAbierta),
  );
}

function activarTerminal(id: number): void {
  if (!terminales.has(id)) return;
  terminalActiva = id;
  for (const [otro, { vista, boton }] of terminales) {
    const activa = otro === id;
    vista.hidden = !activa;
    boton.classList.toggle("activa", activa);
    boton.setAttribute("aria-selected", String(activa));
  }
  if (terminalAbierta) enfocarTerminal(id);
}

function dibujarPestanaTerminal(id: number, nombre: string): HTMLButtonElement {
  const boton = document.createElement("button");
  boton.type = "button";
  boton.className = "terminal-pestana";
  boton.setAttribute("role", "tab");
  boton.title = nombre;
  boton.innerHTML =
    `<svg class="icono" aria-hidden="true"><use href="#i-terminal"/></svg>` +
    `<span class="nombre"></span>` +
    `<span class="cerrar" title="Cerrar terminal" aria-label="Cerrar ${nombre}">` +
    `<svg class="icono" aria-hidden="true"><use href="#i-close"/></svg></span>`;
  boton.querySelector(".nombre")!.textContent = nombre;
  boton.addEventListener("click", (evento) => {
    if ((evento.target as HTMLElement).closest(".cerrar")) return;
    activarTerminal(id);
    if (terminalAbierta) enfocarTerminal(id);
  });
  boton.querySelector(".cerrar")!.addEventListener("click", (evento) => {
    evento.stopPropagation();
    void cerrarTerminal(id);
  });
  $("terminal-pestanas").appendChild(boton);
  return boton;
}

async function crearNuevaPestanaTerminal(): Promise<void> {
  secuenciaTerminal += 1;
  const nombre = `terminal ${secuenciaTerminal}`;
  const vista = document.createElement("div");
  vista.className = "term-vista";
  vista.hidden = terminalActiva !== null;
  $("terminal-vistas").appendChild(vista);
  try {
    // Cada pestaña abre su shell en la carpeta del explorador, si hay una.
    const id = await iniciarPestanaTerminal(vista, estado.carpeta);
    const boton = dibujarPestanaTerminal(id, nombre);
    terminales.set(id, { vista, boton });
    activarTerminal(id);
    ponerEstado(`${nombre}: ${estado.carpeta ?? "sin carpeta"}`);
  } catch (error) {
    vista.remove();
    ponerEstado(`error de terminal: ${error}`);
  }
}

async function cerrarTerminal(id: number): Promise<void> {
  const entrada = terminales.get(id);
  if (!entrada) return;
  terminales.delete(id);
  entrada.boton.remove();
  entrada.vista.remove();
  await cerrarPestanaTerminal(id);
  if (terminalActiva === id) {
    const siguiente = [...terminales.keys()].pop() ?? null;
    terminalActiva = null;
    if (siguiente !== null) activarTerminal(siguiente);
  }
  if (!terminales.size) {
    secuenciaTerminal = 0;
    await alternarTerminal(false);
  }
  ponerEstado("terminal cerrada");
}

async function alternarTerminal(mostrar?: boolean): Promise<void> {
  terminalAbierta = mostrar ?? !terminalAbierta;
  $("panel-terminal").hidden = !terminalAbierta;
  refrescarBotonBarra();
  if (terminalAbierta) {
    if (!terminales.size) {
      await crearNuevaPestanaTerminal();
    } else if (terminalActiva !== null) {
      // Al reabrir, la vista recupera su tamaño y el PTY se reajusta.
      requestAnimationFrame(() => {
        redimensionarTerminal(terminalActiva!);
        enfocarTerminal(terminalActiva!);
      });
    }
  }
}

function iniciarResizeTerminal(): void {
  const agarre = $("terminal-redimensionador");
  const panel = $("panel-terminal");
  const iniciar = (evento: MouseEvent): void => {
    evento.preventDefault();
    const altoInicial = panel.getBoundingClientRect().height;
    const yInicial = evento.clientY;
    const mover = (desplazar: MouseEvent): void => {
      const area = $("area-editor").getBoundingClientRect().height;
      const alto = Math.min(
        Math.max(100, altoInicial + (yInicial - desplazar.clientY)),
        Math.max(120, area * 0.7),
      );
      panel.style.height = `${alto}px`;
      if (terminalActiva !== null) redimensionarTerminal(terminalActiva);
    };
    const soltar = (): void => {
      window.removeEventListener("mousemove", mover);
      window.removeEventListener("mouseup", soltar);
    };
    window.addEventListener("mousemove", mover);
    window.addEventListener("mouseup", soltar);
  };
  agarre.addEventListener("mousedown", iniciar);
}

function iniciarResizeLateral(): void {
  const agarre = $("redimensionador-lateral");
  const lateral = $("explorador");
  const defecto = 236;
  const iniciar = (evento: MouseEvent): void => {
    evento.preventDefault();
    const anchoInicial = lateral.getBoundingClientRect().width;
    const xInicial = evento.clientX;
    const mover = (desplazar: MouseEvent): void => {
      const medio = $("medio").getBoundingClientRect().width;
      const ancho = Math.min(
        Math.max(145, anchoInicial + (desplazar.clientX - xInicial)),
        Math.max(200, medio * 0.5),
      );
      lateral.style.width = `${ancho}px`;
      lateral.style.flexBasis = `${ancho}px`;
    };
    const soltar = (): void => {
      window.removeEventListener("mousemove", mover);
      window.removeEventListener("mouseup", soltar);
    };
    window.addEventListener("mousemove", mover);
    window.addEventListener("mouseup", soltar);
  };
  agarre.addEventListener("mousedown", iniciar);
  agarre.addEventListener("dblclick", () => {
    lateral.style.width = `${defecto}px`;
    lateral.style.flexBasis = `${defecto}px`;
  });
}

const ANCHO_MAS = 32;

/** Cierra el menú de herramientas desbordadas. */
function cerrarMenuHerramientas(): void {
  ($("menu-herramientas") as HTMLElement).hidden = true;
  ($("panel-mas") as HTMLButtonElement).setAttribute("aria-expanded", "false");
}

/**
 * Reparte las herramientas del panel lateral: ancho fijo a la izquierda y
 * las que no quepan van al botón "más" de la derecha con su menú.
 * Para añadir una herramienta basta un `button[data-herramienta]` en el nav.
 */
function ajustarNavegacion(): void {
  const nav = $("panel-navegacion");
  const mas = $("panel-mas") as HTMLButtonElement;
  const menu = $("menu-herramientas");
  const herramientas = [...nav.querySelectorAll<HTMLButtonElement>("button[data-herramienta]")];
  cerrarMenuHerramientas();
  herramientas.forEach((boton) => { boton.hidden = false; });
  mas.hidden = true;
  const estilo = getComputedStyle(nav);
  const gap = Number.parseFloat(estilo.columnGap || "4") || 4;
  const disponible = nav.clientWidth
    - (Number.parseFloat(estilo.paddingLeft || "0") || 0)
    - (Number.parseFloat(estilo.paddingRight || "0") || 0);
  const anchos = herramientas.map((boton) => boton.offsetWidth);
  const sinMas = anchos.reduce((total, ancho) => total + ancho, 0)
    + gap * Math.max(0, herramientas.length - 1);
  let visibles = herramientas.length;
  if (sinMas > disponible) {
    visibles = 0;
    for (let contar = herramientas.length - 1; contar >= 1; contar -= 1) {
      const ancho = anchos.slice(0, contar).reduce((total, actual) => total + actual, 0)
        + gap * (contar - 1) + gap + ANCHO_MAS;
      if (ancho <= disponible) {
        visibles = contar;
        break;
      }
    }
    if (visibles < 1) visibles = 1;
  }
  const ocultas = herramientas.slice(visibles);
  herramientas.forEach((boton, indice) => { boton.hidden = indice >= visibles; });
  if (!ocultas.length) return;
  mas.hidden = false;
  menu.innerHTML = "";
  for (const boton of ocultas) {
    const opcion = document.createElement("button");
    opcion.type = "button";
    opcion.className = `menu-opcion${boton.classList.contains("activo") ? " activa" : ""}`;
    opcion.setAttribute("role", "menuitem");
    const icono = boton.querySelector("svg")?.cloneNode(true) as SVGSVGElement | null;
    if (icono) {
      icono.setAttribute("aria-hidden", "true");
      opcion.appendChild(icono);
    }
    const texto = document.createElement("span");
    texto.textContent = boton.title || boton.getAttribute("aria-label") || "";
    opcion.appendChild(texto);
    opcion.onclick = (evento) => {
      evento.stopPropagation();
      cerrarMenuHerramientas();
      boton.click();
    };
    menu.appendChild(opcion);
  }
}

/** Cablea el botón "más" y observa el ancho para repartir las herramientas. */
function iniciarDesbordeNavegacion(): void {
  const nav = $("panel-navegacion");
  const mas = $("panel-mas") as HTMLButtonElement;
  const menu = $("menu-herramientas");
  mas.onclick = (evento) => {
    evento.stopPropagation();
    if (menu.hidden) {
      menu.hidden = false;
      mas.setAttribute("aria-expanded", "true");
      // Si el menú es más ancho que el panel, alinearlo a la izquierda
      // para que crezca sobre el editor en vez de cortarse en el borde.
      menu.classList.toggle("alinear-izquierda", menu.offsetWidth > nav.clientWidth - 8);
    } else cerrarMenuHerramientas();
  };
  document.addEventListener("click", (evento) => {
    if (!menu.hidden && !nav.contains(evento.target as Node)) cerrarMenuHerramientas();
  });
  document.addEventListener("keydown", (evento) => {
    if (evento.key !== "Escape" || menu.hidden) return;
    cerrarMenuHerramientas();
    mas.focus();
  });
  new ResizeObserver(() => ajustarNavegacion()).observe(nav);
  ajustarNavegacion();
}

const vigilancia = crearVigilancia(estado, ponerEstado, refrescarPestanas, () => cerrando);

async function cerrarAplicacion(): Promise<void> {
  if (cerrando) return;
  cerrando = true;
  try {
    const descartados = new Set<number>();
    for (const tab of estado.tabs) {
      const decision = await confirmarCierre(tab);
      if (decision === "cancelar") return;
      if (decision === "descartar") descartados.add(tab.id);
    }
    respaldo.cancelar();
    respaldo.guardar(descartados);
    await getCurrentWindow().destroy();
  } finally {
    cerrando = false;
  }
}

function mostrarDivision(orientacion: "lado" | "abajo", tab: Tab): void {
  const contenedor = $("editores");
  contenedor.classList.add("dividido");
  contenedor.classList.toggle("vertical", orientacion === "abajo");
  $("editor").style.removeProperty("width");
  $("editor").style.removeProperty("height");
  $("editor-secundario").hidden = false;
  dividirEditor($("editor-secundario"), tab.id, tab.ruta, contenidoTab(tab.id) ?? tab.guardado);
  respaldo.programar();
}

function arrancar(): void {
  crearEditor($("editor"), () => refrescarPestanas(), (id) => {
    const indice = estado.tabs.findIndex((tab) => tab.id === id);
    if (indice >= 0 && indice !== estado.actual) {
      estado.actual = indice;
      refrescarPestanas();
    }
    respaldo.programar();
  });
  const seleccionarTema = iniciarTemas(ponerEstado);
  const ajustes = iniciarAjustes({
    alCambiarTema: (tema) => {
      seleccionarTema(tema);
      ajustes.sincronizar(tema, temaIconosActual());
    },
    alCambiarIconos: (id) => {
      fijarTemaIconos(id, ponerEstado);
      refrescarExplorador();
    },
    alElegirAccion: (id) => manejarAccion(id),
  });
  void iniciarIconos(ponerEstado).then(() => refrescarExplorador());
  let divisionRecuperada: Sesion["division"];
  try {
    const sesion = leerSesion();
    if (sesion) {
      estado.tabs = sesion.documentos.map((documento) => {
        const tab = { id: nuevoId(), ruta: documento.ruta, guardado: documento.guardado };
        crearModelo(tab.id, tab.ruta, documento.contenido);
        return tab;
      });
      estado.actual = sesion.actual;
      estado.carpeta = sesion.carpeta;
      divisionRecuperada = sesion.division;
      ponerEstado("sesión recuperada");
    }
  } catch (error) {
    respaldo.deshabilitar();
    ponerEstado(`error al recuperar la sesión: ${error}`);
  }
  mostrarTab(estado, tabActual(estado).guardado);
  iniciarBarraTitulo();
  if (divisionRecuperada) {
    estado.actual = divisionRecuperada.principal;
    mostrarTab(estado, tabActual(estado).guardado);
    estado.actual = divisionRecuperada.secundaria;
    mostrarDivision(divisionRecuperada.orientacion, tabActual(estado));
    if (divisionRecuperada.activa === "principal") enfocarPrincipal();
  }
  refrescarPestanas();
  refrescarExplorador();
  const confirmarGit = async (ruta: string | null): Promise<boolean> => {
    const normalizar = (valor: string) => valor.replaceAll("\\", "/");
    const sucios = estado.tabs.filter((tab) => estaModificada(tab) && (ruta === null ||
      (tab.ruta !== null && normalizar(tab.ruta).endsWith(`/${normalizar(ruta)}`))));
    if (!sucios.length) return true;
    return await ask("Hay cambios sin guardar en el editor. Git trabaja con los archivos guardados en disco; continuar podría dejar el editor desactualizado. ¿Continuar?", {
      title: "Cambios sin guardar", kind: "warning", okLabel: "Continuar", cancelLabel: "Cancelar",
    });
  };
  refrescarGit = crearPanelGit($("git"), () => estado.carpeta, ponerEstado, (ruta) => void abrirRuta(ruta), confirmarGit, (git) => {
    actualizarBarraTitulo(git);
    raizGit = git ? git.raiz : null;
    refrescarGutter();
  });
  crearMenuRamas(
    $("proyecto-git") as HTMLButtonElement,
    $("menu-ramas"),
    $("rama-nueva") as HTMLInputElement,
    $("lista-ramas"),
    () => estado.carpeta,
    () => ramaGit,
    ponerEstado,
    () => confirmarGit(null),
    async () => { await refrescarGit(); },
  );
  void refrescarGit();
  const busqueda = crearPanelBusqueda($("busqueda"), () => estado.carpeta, async (resultado) => {
    if (await abrirRuta(resultado.ruta)) irAUbicacion(resultado.linea, resultado.columna);
  });
  actualizarBusqueda = busqueda.actualizar;
  const mostrarPanel = (panel: "archivos" | "busqueda" | "git") => {
    gitVisible = panel === "git";
    $("git").hidden = panel !== "git";
    $("arbol").hidden = panel !== "archivos";
    $("busqueda").hidden = panel !== "busqueda";
    for (const [id, activo] of [["panel-git", panel === "git"], ["panel-archivos", panel === "archivos"], ["panel-busqueda", panel === "busqueda"]] as const) {
      $(id).classList.toggle("activo", activo);
      $(id).setAttribute("aria-pressed", String(activo));
    }
    if (gitVisible) void refrescarGit();
    if (panel === "busqueda") busqueda.enfocar();
  };
  $("panel-git").onclick = () => mostrarPanel("git");
  $("panel-archivos").onclick = () => mostrarPanel("archivos");
  $("panel-busqueda").onclick = () => mostrarPanel("busqueda");
  iniciarDesbordeNavegacion();
  const cerrarCarpeta = (): void => {
    void lsp.detenerTodo().catch((error: unknown) => ponerEstado(`error de lenguaje: ${error}`));
    estado.carpeta = null;
    expandidos.clear();
    refrescarExplorador();
    busqueda.actualizar();
    ponerEstado("carpeta cerrada");
    respaldo.programar();
    void refrescarGit();
  };
  const menuCarpeta = $("menu-carpeta");
  const botonCarpeta = $("proyecto-carpeta") as HTMLButtonElement;
  const cerrarMenuCarpeta = (): void => {
    menuCarpeta.hidden = true;
    botonCarpeta.setAttribute("aria-expanded", "false");
  };
  botonCarpeta.onclick = (evento) => {
    evento.stopPropagation();
    ($("menu-cerrar-carpeta") as HTMLButtonElement).style.display = estado.carpeta ? "" : "none";
    if (menuCarpeta.hidden) {
      menuCarpeta.hidden = false;
      botonCarpeta.setAttribute("aria-expanded", "true");
    } else cerrarMenuCarpeta();
  };
  $("menu-abrir-carpeta").onclick = () => {
    cerrarMenuCarpeta();
    ejecutar(abrirCarpeta);
  };
  $("menu-cerrar-carpeta").onclick = () => {
    cerrarMenuCarpeta();
    cerrarCarpeta();
  };
  document.addEventListener("click", (evento) => {
    if (!menuCarpeta.hidden && !menuCarpeta.contains(evento.target as Node) && !botonCarpeta.contains(evento.target as Node)) cerrarMenuCarpeta();
  });
  document.addEventListener("keydown", (evento) => {
    if (evento.key !== "Escape" || menuCarpeta.hidden) return;
    cerrarMenuCarpeta();
    botonCarpeta.focus();
  });
  const ejecutar = (accion: () => Promise<void>) => {
    void accion().catch((error: unknown) => ponerEstado(`error: ${error}`));
  };
  void getCurrentWindow().onCloseRequested((evento) => {
    evento.preventDefault();
    ejecutar(cerrarAplicacion);
  }).catch((error: unknown) => ponerEstado(`error al proteger el cierre: ${error}`));
  vigilancia.iniciar();
  configurarTerminal(ponerEstado, (id) => ponerEstado(`terminal ${id} terminada: pulsa reiniciar`));
  iniciarResizeTerminal();
  iniciarResizeLateral();
  refrescarBotonBarra();
  $("btn-terminal-barra").onclick = () => ejecutar(() => alternarTerminal());
  $("btn-term-nueva").onclick = () => ejecutar(crearNuevaPestanaTerminal);
  $("btn-term-ocultar").onclick = () => ejecutar(() => alternarTerminal(false));
  $("btn-term-reiniciar").onclick = () => ejecutar(async () => {
    if (terminalActiva !== null) await reiniciarTerminal(terminalActiva, estado.carpeta);
  });
  $("btn-term-limpiar").onclick = () => {
    if (terminalActiva !== null) limpiarTerminal(terminalActiva);
  };
  const manejarAccion = (payload: string): void => {
    if (payload.startsWith("tema-")) {
      const tema = payload.slice(5);
      if (!esTemaVisual(tema)) return;
      seleccionarTema(tema);
      ajustes.sincronizar(tema, temaIconosActual());
      return;
    }
    switch (payload) {
      case "lenguaje-definicion": ejecutar(lsp.irADefinicion); break;
      case "extensiones-abrir": abrirExtensiones(ponerEstado); break;
      case "lenguaje-configurar": lsp.abrirDialogo(); break;
      case "paleta-comandos": abrirPaleta(manejarAccion); break;
      case "abrir-rapido": ejecutar(() => abrirSelector(estado.carpeta, abrirRuta, ponerEstado)); break;
      case "archivo-nuevo": nuevoTab(); break;
      case "archivo-abrir": ejecutar(abrirArchivo); break;
      case "archivo-carpeta": ejecutar(abrirCarpeta); break;
      case "archivo-guardar": ejecutar(guardarActual); break;
      case "archivo-guardar-como": ejecutar(guardarComo); break;
      case "archivo-cerrar": ejecutar(() => cerrarTab(estado.actual)); break;
      case "editar-buscar": buscarEnArchivo(false); break;
      case "editar-reemplazar": buscarEnArchivo(true); break;
      case "ver-git": mostrarPanel("git"); break;
      case "buscar-proyecto": mostrarPanel("busqueda"); break;
      case "ver-dividir-lado":
      case "ver-dividir-abajo": {
        mostrarDivision(payload === "ver-dividir-abajo" ? "abajo" : "lado", tabActual(estado));
        break;
      }
      case "ver-cerrar-division":
        cerrarDivision();
        $("editor-secundario").hidden = true;
        $("editores").classList.remove("dividido", "vertical");
        $("editor").style.removeProperty("width");
        $("editor").style.removeProperty("height");
        respaldo.programar();
        break;
      case "aplicacion-salir": ejecutar(cerrarAplicacion); break;
      case "terminal-alternar": ejecutar(() => alternarTerminal()); break;
      case "terminal-limpiar":
      case "terminal-reiniciar":
        ejecutar(async () => {
          if (!terminalAbierta) await alternarTerminal(true);
          if (terminalActiva === null) return;
          if (payload === "terminal-limpiar") limpiarTerminal(terminalActiva);
          else await reiniciarTerminal(terminalActiva, estado.carpeta);
        });
        break;
    }
  };
  void listen<string>("menu-accion", ({ payload }) => manejarAccion(payload))
    .catch((error: unknown) => ponerEstado(`error al conectar el menú: ${error}`));
}

document.addEventListener("DOMContentLoaded", arrancar);
