/** Estado global del editor (una pestaña = un documento abierto). */

export interface Tab {
  id: number;
  /** Ruta en disco; `null` si aún no se guardó nunca. */
  ruta: string | null;
  /** Contenido en el último guardado (para detectar `dirty`). */
  guardado: string;
}

export interface Estado {
  tabs: Tab[];
  actual: number;
  carpeta: string | null;
}

let siguienteId = 1;

export function estadoInicial(): Estado {
  return { tabs: [{ id: siguienteId++, ruta: null, guardado: "" }], actual: 0, carpeta: null };
}

export function nuevoId(): number {
  return siguienteId++;
}

export function tabActual(estado: Estado): Tab {
  return estado.tabs[estado.actual];
}

/** Título de pestaña: nombre de archivo o "sin título", con ● si hay cambios. */
export function tituloTab(tab: Tab, dirty: boolean): string {
  const base = tab.ruta ? tab.ruta.split(/[\\/]/).pop() || tab.ruta : "sin título";
  return dirty ? `● ${base}` : base;
}
