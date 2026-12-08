/** Marcas de Git en el margen del editor: líneas nuevas, modificadas y eliminadas. */
import type * as monaco from "monaco-editor/editor/editor.api";

export type ClaseGutter = "nuevo" | "modificado" | "eliminado";

export interface MarcaGutter {
  /** Primera línea del fichero nuevo (1-based). */
  linea: number;
  /** Última línea del fichero nuevo (1-based). */
  hasta: number;
  clase: ClaseGutter;
}

/**
 * Convierte un diff unificado con contexto cero en marcas por línea del
 * fichero nuevo. Un fragmento solo con `+` es nuevo, solo con `-` es una
 * eliminación (se señala la línea vecina) y la mezcla es modificación.
 */
export function analizarDiff(diff: string): MarcaGutter[] {
  const marcas: MarcaGutter[] = [];
  const lineas = diff.split("\n");
  const cabecera = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/;
  let i = 0;
  while (i < lineas.length) {
    const coincidencia = cabecera.exec(lineas[i]);
    if (!coincidencia) {
      i += 1;
      continue;
    }
    const inicio = Number(coincidencia[1]);
    const cantidad = coincidencia[2] === undefined ? 1 : Number(coincidencia[2]);
    let suma = false;
    let resta = false;
    i += 1;
    // El cuerpo mezcla `+`/`-` con contexto (` `) si el diff lo trae.
    while (
      i < lineas.length &&
      (lineas[i].startsWith("+") ||
        lineas[i].startsWith("-") ||
        lineas[i].startsWith(" ") ||
        lineas[i].startsWith("\\"))
    ) {
      if (lineas[i].startsWith("+")) suma = true;
      else if (lineas[i].startsWith("-")) resta = true;
      i += 1;
    }
    if (suma && !resta && cantidad > 0) {
      marcas.push({ linea: inicio, hasta: inicio + cantidad - 1, clase: "nuevo" });
    } else if (resta && !suma) {
      const vecina = Math.max(1, inicio);
      marcas.push({ linea: vecina, hasta: vecina, clase: "eliminado" });
    } else if (suma && cantidad > 0) {
      marcas.push({ linea: inicio, hasta: inicio + cantidad - 1, clase: "modificado" });
    }
  }
  return marcas;
}

const adornos = new Map<monaco.editor.ITextModel, string[]>();
const enganchados = new Set<monaco.editor.ITextModel>();

/** Pinta las marcas sobre cada vista que muestre el modelo. */
export function mostrarGutter(
  editores: monaco.editor.IStandaloneCodeEditor[],
  modelo: monaco.editor.ITextModel,
  marcas: MarcaGutter[],
): void {
  const editor = editores[0];
  if (!editor) return;
  if (!enganchados.has(modelo)) {
    enganchados.add(modelo);
    modelo.onWillDispose(() => {
      enganchados.delete(modelo);
      adornos.delete(modelo);
    });
  }
  const anteriores = adornos.get(modelo) ?? [];
  const siguientes = marcas.map((marca) => ({
    range: {
      startLineNumber: marca.linea,
      startColumn: 1,
      endLineNumber: marca.hasta,
      endColumn: 1,
    },
    options: {
      isWholeLine: true,
      glyphMarginClassName: `gutter-marca gutter-${marca.clase}`,
    },
  }));
  adornos.set(modelo, editor.deltaDecorations(anteriores, siguientes));
}

/** Retira las marcas del modelo, si las tiene. */
export function ocultarGutter(
  editores: monaco.editor.IStandaloneCodeEditor[],
  modelo: monaco.editor.ITextModel,
): void {
  const anteriores = adornos.get(modelo);
  const editor = editores[0];
  if (!anteriores?.length || !editor) return;
  editor.deltaDecorations(anteriores, []);
  adornos.set(modelo, []);
}
