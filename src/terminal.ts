/** Terminales xterm.js con pestañas, cada una atada a un PTY del backend por id. */

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Terminal, type ITheme } from "xterm";
import { FitAddon } from "xterm-addon-fit";
import "xterm/css/xterm.css";

interface SalidaPty {
  id: number;
  texto: string;
}

interface FinPty {
  id: number;
}

interface VistaTerminal {
  term: Terminal;
  fit: FitAddon;
  vista: HTMLElement;
  observador: ResizeObserver;
}

const FUENTE_TERMINAL =
  '"HackNerdMono", "Hack Nerd Font Mono", "Hack Nerd Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

const vistas = new Map<number, VistaTerminal>();
let eventosRegistrados = false;
let informarError: (mensaje: string) => void = () => {};
let informarFin: (id: number) => void = () => {};

function coloresTerminal(): ITheme {
  const estilos = getComputedStyle(document.documentElement);
  const color = (nombre: string) => estilos.getPropertyValue(nombre).trim();
  return {
    background: color("--editor"), foreground: color("--texto"), cursor: color("--verde"),
    selectionBackground: color("--seleccion"),
    black: color("--ansi-negro"), red: color("--ansi-rojo"), green: color("--ansi-verde"),
    yellow: color("--ansi-amarillo"), blue: color("--ansi-azul"), magenta: color("--ansi-magenta"),
    cyan: color("--ansi-cian"), white: color("--ansi-blanco"),
    brightBlack: color("--linea-numero"), brightRed: color("--ansi-rojo"),
    brightGreen: color("--ansi-verde"), brightYellow: color("--ansi-amarillo"),
    brightBlue: color("--ansi-azul"), brightMagenta: color("--ansi-magenta"),
    brightCyan: color("--ansi-cian"), brightWhite: color("--ansi-blanco"),
  };
}

export function aplicarTemaTerminal(): void {
  for (const vista of vistas.values()) vista.term.options.theme = coloresTerminal();
}

function normalizarSalida(payload: unknown): SalidaPty | null {
  if (typeof payload === "string") return null;
  const carga = payload as Partial<SalidaPty>;
  if (typeof carga.id === "number" && typeof carga.texto === "string") {
    return { id: carga.id, texto: carga.texto };
  }
  return null;
}

function normalizarFin(payload: unknown): number | null {
  if (typeof payload === "number") return payload;
  const carga = payload as Partial<FinPty>;
  return typeof carga.id === "number" ? carga.id : null;
}

async function asegurarEventos(): Promise<void> {
  if (eventosRegistrados) return;
  const cancelar: Array<() => void> = [];
  try {
    cancelar.push(await listen<SalidaPty | string>("pty-salida", (e) => {
      const salida = normalizarSalida(e.payload);
      if (!salida) return;
      vistas.get(salida.id)?.term.write(salida.texto);
    }));
    cancelar.push(await listen<FinPty | number>("pty-fin", (e) => {
      const id = normalizarFin(e.payload);
      if (id === null) return;
      vistas.get(id)?.term.writeln("\r\n[el shell terminó: pulsa reiniciar]");
      informarFin(id);
    }));
    eventosRegistrados = true;
  } catch (error) {
    cancelar.forEach((desconectar) => desconectar());
    throw error;
  }
}

/** Registra los avisos globales del gestor (llamar una vez al arrancar). */
export function configurarTerminal(
  alEstado: (mensaje: string) => void,
  alFin: (id: number) => void,
): void {
  informarError = alEstado;
  informarFin = alFin;
}

function ajustar(id: number): void {
  const vista = vistas.get(id);
  if (!vista || !vista.vista.clientWidth || !vista.vista.clientHeight) return;
  vista.fit.fit();
  void invoke("pty_redimensionar", { id, columnas: vista.term.cols, filas: vista.term.rows })
    .catch((error: unknown) => informarError(`error de terminal: ${error}`));
}

/**
 * Arranca un PTY en `cwd` (la carpeta abierta del explorador, si la hay)
 * y monta su xterm dentro de `vista`. Devuelve el id de la pestaña.
 */
export async function iniciarPestanaTerminal(
  vista: HTMLElement,
  cwd: string | null,
): Promise<number> {
  await asegurarEventos();
  const id = await invoke<number>("pty_iniciar", { cwd });
  const term = new Terminal({
    fontFamily: FUENTE_TERMINAL,
    fontSize: 13,
    theme: coloresTerminal(),
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  term.open(vista);
  term.onData((datos) => {
    // El PTY espera bytes UTF-8, no puntos de código.
    const bytes = new TextEncoder().encode(datos);
    void invoke("pty_escribir", { id, datos: Array.from(bytes) })
      .catch((error: unknown) => informarError(`error de terminal: ${error}`));
  });
  const observador = new ResizeObserver(() => ajustar(id));
  observador.observe(vista);
  vistas.set(id, { term, fit, vista, observador });
  fit.fit();
  await invoke("pty_redimensionar", { id, columnas: term.cols, filas: term.rows });
  return id;
}

export async function reiniciarTerminal(id: number, cwd: string | null): Promise<void> {
  const vista = vistas.get(id);
  vista?.term.clear();
  await invoke("pty_reiniciar", { id, cwd });
  if (vista) ajustar(id);
}

export function limpiarTerminal(id: number): void {
  const vista = vistas.get(id);
  vista?.term.clear();
  vista?.term.focus();
}

export function enfocarTerminal(id: number): void {
  const vista = vistas.get(id);
  if (!vista) return;
  vista.term.focus();
  ajustar(id);
}

export function redimensionarTerminal(id: number): void {
  ajustar(id);
}

/** Desmonta la vista y cierra su PTY en el backend. */
export async function cerrarPestanaTerminal(id: number): Promise<void> {
  const vista = vistas.get(id);
  vistas.delete(id);
  vista?.observador.disconnect();
  vista?.term.dispose();
  try {
    await invoke("pty_cerrar", { id });
  } catch (error) {
    informarError(`error al cerrar la terminal: ${error}`);
  }
}

export function terminalVisible(): boolean {
  return vistas.size > 0;
}
