/** Terminal xterm.js conectada al PTY del backend por eventos. */

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Terminal, type ITheme } from "xterm";
import { FitAddon } from "xterm-addon-fit";
import "xterm/css/xterm.css";

let term: Terminal | null = null;
let fit: FitAddon | null = null;
let arrancada = false;
let eventosRegistrados = false;
let informarError: (mensaje: string) => void = () => {};
let informarTitulo: (titulo: string) => void = () => {};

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
  if (term) term.options.theme = coloresTerminal();
}

export function terminalVisible(): boolean {
  return term !== null;
}

async function asegurarArranque(cwd: string | null): Promise<void> {
  if (!eventosRegistrados) {
    const cancelar: Array<() => void> = [];
    try {
      cancelar.push(await listen<string>("pty-salida", (e) => term?.write(e.payload)));
      cancelar.push(await listen("pty-fin", () => term?.writeln("\r\n[el shell terminó: pulsa reiniciar]")));
      cancelar.push(await listen<string>("pty-titulo", (e) => informarTitulo(e.payload)));
      eventosRegistrados = true;
    } catch (error) {
      cancelar.forEach((desconectar) => desconectar());
      throw error;
    }
  }
  if (arrancada) return;
  await invoke("pty_iniciar", { cwd });
  arrancada = true;
}

/** Crea la terminal dentro de `contenedor`. Llamar al mostrar el panel. */
export async function crearTerminal(
  contenedor: HTMLElement,
  cwd: string | null,
  alTitulo: (titulo: string) => void,
  alEstado: (mensaje: string) => void,
): Promise<void> {
  informarError = alEstado;
  informarTitulo = alTitulo;
  if (term) {
    await asegurarArranque(cwd);
    fit?.fit();
    await invoke("pty_redimensionar", { columnas: term.cols, filas: term.rows });
    return;
  }
  term = new Terminal({
    fontFamily: '"Hack Nerd Font Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    fontSize: 13,
    theme: coloresTerminal(),
  });
  fit = new FitAddon();
  term.loadAddon(fit);
  term.open(contenedor);
  term.onData((datos) => {
    // El PTY espera bytes UTF-8, no puntos de código.
    const bytes = new TextEncoder().encode(datos);
    void invoke("pty_escribir", { datos: Array.from(bytes) }).catch((error: unknown) => informarError(`error de terminal: ${error}`));
  });
  new ResizeObserver(() => {
    if (!arrancada || !term || !contenedor.clientWidth || !contenedor.clientHeight) return;
    fit?.fit();
    void invoke("pty_redimensionar", { columnas: term.cols, filas: term.rows })
      .catch((error: unknown) => informarError(`error de terminal: ${error}`));
  }).observe(contenedor);
  await asegurarArranque(cwd);
  fit.fit();
  await invoke("pty_redimensionar", { columnas: term.cols, filas: term.rows });
}

export async function reiniciarTerminal(cwd: string | null): Promise<void> {
  term?.clear();
  if (!arrancada) await asegurarArranque(cwd);
  else await invoke("pty_reiniciar", { cwd });
}

export function limpiarTerminal(): void {
  term?.clear();
  term?.focus();
}
