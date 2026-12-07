/** Preferencia visual compartida por la interfaz, Monaco y la terminal. */
import { aplicarTemaEditor } from "./editor";
import { aplicarTemaTerminal } from "./terminal";
import { invoke } from "@tauri-apps/api/core";

type Tema = "bosque" | "medianoche" | "papel" | "nieve";
type Preferencia = Tema | "sistema";
const clave = "dazt-tema";
const preferencias: readonly string[] = ["sistema", "bosque", "medianoche", "papel", "nieve"];

export function iniciarTemas(alError: (mensaje: string) => void): (valor: string) => void {
  const sistema = window.matchMedia("(prefers-color-scheme: dark)");
  let preferencia: Preferencia = "bosque";
  try {
    const guardada = localStorage.getItem(clave);
    if (guardada && preferencias.includes(guardada)) preferencia = guardada as Preferencia;
  } catch {
    alError("error: no se pudo leer la preferencia de tema");
  }

  const aplicar = () => {
    const tema: Tema = preferencia === "sistema" ? (sistema.matches ? "bosque" : "papel") : preferencia;
    document.documentElement.dataset.tema = tema;
    try {
      aplicarTemaEditor(tema, tema === "bosque" || tema === "medianoche");
      aplicarTemaTerminal();
    } catch (error) {
      alError(`error al aplicar el tema: ${error}`);
    }
  };

  const actualizarMenu = () => {
    void invoke("actualizar_tema_menu", { tema: preferencia }).catch((error: unknown) => {
      alError(`error al actualizar el menú de temas: ${error}`);
    });
  };
  aplicar();
  actualizarMenu();
  sistema.addEventListener("change", () => {
    if (preferencia === "sistema") aplicar();
  });
  return (valor: string) => {
    if (!preferencias.includes(valor)) return;
    preferencia = valor as Preferencia;
    aplicar();
    actualizarMenu();
    try {
      localStorage.setItem(clave, preferencia);
    } catch {
      alError("error: no se pudo guardar la preferencia de tema");
    }
  };
}
