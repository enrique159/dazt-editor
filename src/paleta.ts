/** Acceso rápido a las acciones más habituales mediante el teclado. */
const acciones = [
  ["archivo-nuevo", "Nuevo archivo"],
  ["archivo-abrir", "Abrir archivo"],
  ["archivo-carpeta", "Abrir carpeta"],
  ["abrir-rapido", "Abrir archivo rápidamente"],
  ["archivo-guardar", "Guardar archivo"],
  ["archivo-guardar-como", "Guardar archivo como"],
  ["archivo-cerrar", "Cerrar pestaña"],
  ["editar-buscar", "Buscar en archivo"],
  ["editar-reemplazar", "Reemplazar en archivo"],
  ["buscar-proyecto", "Buscar en proyecto"],
  ["ver-git", "Mostrar control de versiones"],
  ["lenguaje-configurar", "Configurar servidores de lenguaje"],
  ["lenguaje-definicion", "Ir a definición"],
  ["extensiones-abrir", "Administrar extensiones locales"],
  ["ver-dividir-lado", "Dividir editor a un lado"],
  ["ver-dividir-abajo", "Dividir editor abajo"],
  ["ver-cerrar-division", "Cerrar división"],
  ["terminal-alternar", "Mostrar u ocultar terminal"],
  ["terminal-limpiar", "Limpiar terminal"],
  ["terminal-reiniciar", "Reiniciar terminal"],
  ["tema-sistema", "Tema: sistema"],
  ["tema-bosque", "Tema: bosque"],
  ["tema-medianoche", "Tema: medianoche"],
  ["tema-papel", "Tema: papel"],
  ["tema-nieve", "Tema: nieve"],
] as const;

export function abrirPaleta(ejecutar: (id: string) => void): void {
  const dialogo = document.createElement("dialog");
  dialogo.className = "selector-archivos";
  dialogo.setAttribute("aria-label", "Paleta de comandos");
  dialogo.innerHTML = `<input class="selector-entrada" aria-label="Filtrar comandos" placeholder="Escribe una acción" autocomplete="off" />
    <p class="selector-aviso" aria-live="polite"></p><div class="selector-lista" role="listbox"></div>`;
  const entrada = dialogo.querySelector<HTMLInputElement>("input")!;
  const aviso = dialogo.querySelector<HTMLElement>(".selector-aviso")!;
  const lista = dialogo.querySelector<HTMLElement>(".selector-lista")!;
  let visibles: Array<readonly [string, string]> = [];
  let indice = 0;
  function seleccionar(id: string): void { dialogo.close(); ejecutar(id); }
  function pintar(): void {
    visibles = acciones.filter(([, nombre]) => nombre.toLocaleLowerCase().includes(entrada.value.toLocaleLowerCase()));
    indice = Math.min(indice, Math.max(0, visibles.length - 1));
    aviso.textContent = `${visibles.length} acciones`;
    lista.replaceChildren();
    visibles.forEach(([id, nombre], numero) => {
      const boton = document.createElement("button");
      boton.type = "button";
      boton.className = `selector-opcion${numero === indice ? " activa" : ""}`;
      boton.setAttribute("role", "option");
      boton.setAttribute("aria-selected", String(numero === indice));
      boton.textContent = nombre;
      boton.onclick = () => seleccionar(id);
      lista.append(boton);
    });
    lista.querySelector<HTMLElement>(".activa")?.scrollIntoView({ block: "nearest" });
  }
  entrada.addEventListener("input", () => { indice = 0; pintar(); });
  entrada.addEventListener("keydown", (evento) => {
    if (evento.key === "ArrowDown" || evento.key === "ArrowUp") {
      evento.preventDefault();
      indice = Math.max(0, Math.min(visibles.length - 1, indice + (evento.key === "ArrowDown" ? 1 : -1)));
      pintar();
    } else if (evento.key === "Enter" && visibles[indice]) {
      evento.preventDefault();
      seleccionar(visibles[indice][0]);
    }
  });
  dialogo.addEventListener("close", () => dialogo.remove());
  document.body.append(dialogo);
  dialogo.showModal();
  pintar();
  entrada.focus();
}
