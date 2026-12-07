/** Respaldo local de documentos y carpeta para recuperar la sesión. */
export interface DocumentoSesion {
  ruta: string | null;
  guardado: string;
  contenido: string;
}

export interface Sesion {
  version: 1;
  documentos: DocumentoSesion[];
  actual: number;
  carpeta: string | null;
  division?: { orientacion: "lado" | "abajo"; principal: number; secundaria: number; activa: "principal" | "secundaria" };
}

const clave = "dazt-sesion-v1";

export function leerSesion(): Sesion | null {
  const valor = localStorage.getItem(clave);
  if (!valor) return null;
  const dato: unknown = JSON.parse(valor);
  if (typeof dato !== "object" || dato === null) throw new Error("formato de sesión inválido");
  const sesion = dato as Record<string, unknown>;
  if (sesion.version !== 1 || !Array.isArray(sesion.documentos) || sesion.documentos.length === 0 ||
      !Number.isInteger(sesion.actual) || (sesion.carpeta !== null && typeof sesion.carpeta !== "string")) {
    throw new Error("formato de sesión inválido");
  }
  const documentos: DocumentoSesion[] = sesion.documentos.map((item: unknown) => {
    if (typeof item !== "object" || item === null) throw new Error("documento de sesión inválido");
    const documento = item as Record<string, unknown>;
    if ((documento.ruta !== null && typeof documento.ruta !== "string") ||
        typeof documento.guardado !== "string" || typeof documento.contenido !== "string") {
      throw new Error("documento de sesión inválido");
    }
    return { ruta: documento.ruta as string | null, guardado: documento.guardado, contenido: documento.contenido };
  });
  const actual = sesion.actual as number;
  if (actual < 0 || actual >= documentos.length) throw new Error("pestaña de sesión inválida");
  let division: Sesion["division"];
  if (sesion.division !== undefined) {
    if (typeof sesion.division !== "object" || sesion.division === null) throw new Error("división de sesión inválida");
    const valor = sesion.division as Record<string, unknown>;
    if ((valor.orientacion !== "lado" && valor.orientacion !== "abajo") ||
        (valor.activa !== "principal" && valor.activa !== "secundaria") ||
        !Number.isInteger(valor.principal) || !Number.isInteger(valor.secundaria) ||
        (valor.principal as number) < 0 || (valor.principal as number) >= documentos.length ||
        (valor.secundaria as number) < 0 || (valor.secundaria as number) >= documentos.length) {
      throw new Error("división de sesión inválida");
    }
    division = { orientacion: valor.orientacion, activa: valor.activa, principal: valor.principal as number, secundaria: valor.secundaria as number };
  }
  return { version: 1, documentos, actual, carpeta: sesion.carpeta as string | null, ...(division ? { division } : {}) };
}

export function escribirSesion(sesion: Sesion): void {
  localStorage.setItem(clave, JSON.stringify(sesion));
}
