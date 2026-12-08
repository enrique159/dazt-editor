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
  reemplazarEnVistas,
} from "./editor";
import { dibujarArbol } from "./explorador";
import { esTemaVisual } from "./temas";
import { iniciarAjustes } from "./ajustes";
import { fijarTemaIconos, iniciarIconos, temaIconosActual } from "./iconos";
import { crearPanelGit, type EstadoGit } from "./git";
import { crearPanelBusqueda } from "./busqueda";
import { abrirSelector } from "./abrir-rapido";
import { abrirPaleta } from "./paleta";
import { crearGestorLsp } from "./lsp";
import { abrirExtensiones } from "./extensiones";
import { dibujarPestanas } from "./pestanas";
import { estadoInicial, nuevoId, tabActual, tituloTab, type Estado, type Tab } from "./estado";
import { crearTerminal, limpiarTerminal, reiniciarTerminal } from "./terminal";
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

function actualizarBarraTitulo(git: EstadoGit | null): void {
  const carpeta = $("proyecto-carpeta");
  const detalle = $("proyecto-git");
  if (!estado.carpeta) {
    carpeta.textContent = "Sin carpeta";
    detalle.hidden = true;
    return;
  }
  carpeta.textContent = nombreBase(estado.carpeta);
  if (!git) {
    detalle.hidden = true;
    return;
  }
  const worktree = nombreBase(git.raiz);
  detalle.hidden = false;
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
    if ((evento.target as HTMLElement).closest("button")) return;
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
  ($("btn-cerrar-carpeta") as HTMLButtonElement).hidden = false;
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
  dibujarArbol(arbol, estado.carpeta, expandidos, (ruta) => void abrirRuta(ruta), refrescarExplorador);
}

async function alternarTerminal(): Promise<void> {
  terminalAbierta = !terminalAbierta;
  $("panel-terminal").hidden = !terminalAbierta;
  if (terminalAbierta) {
    await crearTerminal($("terminal"), estado.carpeta, (t) => {
      $("terminal-titulo").textContent = t ? `Terminal · ${t}` : "Terminal";
    }, ponerEstado);
  }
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
      ($("btn-cerrar-carpeta") as HTMLButtonElement).hidden = !estado.carpeta;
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
  refrescarGit = crearPanelGit($("git"), () => estado.carpeta, ponerEstado, (ruta) => void abrirRuta(ruta), async (ruta) => {
    const normalizar = (valor: string) => valor.replaceAll("\\", "/");
    const sucios = estado.tabs.filter((tab) => estaModificada(tab) && (ruta === null ||
      (tab.ruta !== null && normalizar(tab.ruta).endsWith(`/${normalizar(ruta)}`))));
    if (!sucios.length) return true;
    return await ask("Hay cambios sin guardar en el editor. Git trabaja con los archivos guardados en disco; continuar podría dejar el editor desactualizado. ¿Continuar?", {
      title: "Cambios sin guardar", kind: "warning", okLabel: "Continuar", cancelLabel: "Cancelar",
    });
  }, (git) => actualizarBarraTitulo(git));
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
  $("btn-cerrar-carpeta").onclick = () => {
    void lsp.detenerTodo().catch((error: unknown) => ponerEstado(`error de lenguaje: ${error}`));
    estado.carpeta = null;
    expandidos.clear();
    ($("btn-cerrar-carpeta") as HTMLButtonElement).hidden = true;
    refrescarExplorador();
    busqueda.actualizar();
    ponerEstado("carpeta cerrada");
    respaldo.programar();
    void refrescarGit();
  };
  const ejecutar = (accion: () => Promise<void>) => {
    void accion().catch((error: unknown) => ponerEstado(`error: ${error}`));
  };
  void getCurrentWindow().onCloseRequested((evento) => {
    evento.preventDefault();
    ejecutar(cerrarAplicacion);
  }).catch((error: unknown) => ponerEstado(`error al proteger el cierre: ${error}`));
  vigilancia.iniciar();
  $("btn-term-ocultar").onclick = () => ejecutar(alternarTerminal);
  $("btn-term-reiniciar").onclick = () => ejecutar(() => reiniciarTerminal(estado.carpeta));
  $("btn-term-limpiar").onclick = () => limpiarTerminal();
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
      case "terminal-alternar": ejecutar(alternarTerminal); break;
      case "terminal-limpiar":
      case "terminal-reiniciar":
        ejecutar(async () => {
          if (!terminalAbierta) await alternarTerminal();
          if (payload === "terminal-limpiar") limpiarTerminal();
          else await reiniciarTerminal(estado.carpeta);
        });
        break;
    }
  };
  void listen<string>("menu-accion", ({ payload }) => manejarAccion(payload))
    .catch((error: unknown) => ponerEstado(`error al conectar el menú: ${error}`));
}

document.addEventListener("DOMContentLoaded", arrancar);
