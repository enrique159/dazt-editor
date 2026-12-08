/** Menú flotante de clic derecho y pequeño diálogo para pedir un nombre. */

export interface OpcionMenu {
  etiqueta: string;
  icono?: string;
  /** Acción destructiva: se pinta en rojo. */
  peligro?: boolean;
  accion: () => void;
}

export interface SeparadorMenu {
  separador: true;
}

export type ItemMenu = OpcionMenu | SeparadorMenu;

let abierto: HTMLElement | null = null;

function cerrar(): void {
  abierto?.remove();
  abierto = null;
}

/** Muestra el menú en (x, y), ajustado a la ventana. Se cierra solo. */
export function mostrarMenuContextual(x: number, y: number, items: ItemMenu[]): void {
  cerrar();
  const menu = document.createElement("div");
  menu.className = "menu-contextual";
  menu.setAttribute("role", "menu");
  const botones: HTMLButtonElement[] = [];
  for (const item of items) {
    if ("separador" in item) {
      const linea = document.createElement("div");
      linea.className = "menu-separador";
      menu.append(linea);
      continue;
    }
    const opcion = document.createElement("button");
    opcion.type = "button";
    opcion.className = "menu-opcion" + (item.peligro ? " peligro" : "");
    opcion.setAttribute("role", "menuitem");
    if (item.icono) {
      opcion.innerHTML = `<svg class="icono" aria-hidden="true"><use href="${item.icono}"></use></svg>`;
    }
    const texto = document.createElement("span");
    texto.textContent = item.etiqueta;
    opcion.append(texto);
    opcion.onclick = (evento) => {
      evento.stopPropagation();
      const accion = item.accion;
      cerrar();
      accion();
    };
    menu.append(opcion);
    botones.push(opcion);
  }
  document.body.append(menu);
  // Ajustar a la ventana una vez medido.
  const ancho = menu.offsetWidth;
  const alto = menu.offsetHeight;
  menu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - ancho - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - alto - 8))}px`;
  abierto = menu;
  const fuera = (evento: PointerEvent): void => {
    if (abierto === menu && !menu.contains(evento.target as Node)) cerrar();
  };
  const tecla = (evento: KeyboardEvent): void => {
    if (abierto !== menu) return;
    if (evento.key === "Escape") {
      evento.stopPropagation();
      cerrar();
    } else if (evento.key === "ArrowDown" || evento.key === "ArrowUp") {
      evento.preventDefault();
      const actual = botones.indexOf(document.activeElement as HTMLButtonElement);
      const siguiente = evento.key === "ArrowDown" ? actual + 1 : actual - 1;
      botones[(siguiente + botones.length) % botones.length]?.focus();
    }
  };
  // Los oyentes viven lo que el menú: se retiran al cerrarse.
  const observar = new MutationObserver(() => {
    if (!document.contains(menu)) {
      document.removeEventListener("pointerdown", fuera, true);
      document.removeEventListener("keydown", tecla, true);
      observar.disconnect();
      if (abierto === menu) abierto = null;
    }
  });
  observar.observe(document.body, { childList: true });
  document.addEventListener("pointerdown", fuera, true);
  document.addEventListener("keydown", tecla, true);
  botones[0]?.focus();
}

/**
 * Pide un texto corto (p. ej. un nombre de archivo) con un diálogo modal.
 * Devuelve `null` al cancelar.
 */
export function pedirTexto(titulo: string, valor: string): Promise<string | null> {
  return new Promise((resolver) => {
    cerrar();
    const dialogo = document.createElement("dialog");
    dialogo.className = "git-dialogo git-dialogo-pequeno";
    const cabecera = document.createElement("div");
    cabecera.className = "git-dialogo-cabecera";
    const fuerte = document.createElement("strong");
    fuerte.textContent = titulo;
    const cerrarBoton = document.createElement("button");
    cerrarBoton.type = "button";
    cerrarBoton.className = "git-boton";
    cerrarBoton.textContent = "Cancelar";
    cabecera.append(fuerte, cerrarBoton);
    const entrada = document.createElement("input");
    entrada.className = "git-nueva-rama";
    entrada.value = valor;
    entrada.setAttribute("aria-label", titulo);
    // Preselecciona el nombre sin la extensión para reescribir rápido.
    const punto = valor.lastIndexOf(".");
    entrada.setSelectionRange(0, punto > 0 ? punto : valor.length);
    const aceptar = document.createElement("button");
    aceptar.type = "button";
    aceptar.className = "git-boton";
    aceptar.textContent = "Aceptar";
    aceptar.style.margin = "0 12px 12px";
    dialogo.append(cabecera, entrada, aceptar);
    let resuelto = false;
    const terminar = (valor: string | null): void => {
      if (resuelto) return;
      resuelto = true;
      dialogo.close();
      dialogo.remove();
      resolver(valor);
    };
    cerrarBoton.onclick = () => terminar(null);
    aceptar.onclick = () => terminar(entrada.value.trim() || null);
    entrada.onkeydown = (evento) => {
      if (evento.key === "Enter") terminar(entrada.value.trim() || null);
    };
    dialogo.addEventListener("close", () => terminar(null));
    document.body.append(dialogo);
    dialogo.showModal();
    entrada.focus();
  });
}
