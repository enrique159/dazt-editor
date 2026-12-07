/** Adaptadores entre capacidades LSP y proveedores de Monaco. */
import * as monaco from "monaco-editor/editor/editor.api";
import type { ClienteLsp } from "./lsp-transporte";

export interface ConexionDocumento {
  cliente: ClienteLsp;
  uri: string;
  capacidades: Record<string, unknown>;
}
type Obtener = (modelo: monaco.editor.ITextModel) => ConexionDocumento | undefined;

type Posicion = { line: number; character: number };
type Rango = { start: Posicion; end: Posicion };
function rango(valor: Rango): monaco.IRange {
  return { startLineNumber: valor.start.line + 1, startColumn: valor.start.character + 1, endLineNumber: valor.end.line + 1, endColumn: valor.end.character + 1 };
}
function posicion(valor: monaco.Position): Posicion { return { line: valor.lineNumber - 1, character: valor.column - 1 }; }
function textoHover(valor: unknown): string {
  if (typeof valor === "string") return valor;
  if (Array.isArray(valor)) return valor.map(textoHover).filter(Boolean).join("\n\n");
  if (valor && typeof valor === "object" && "value" in valor && typeof valor.value === "string") return valor.value;
  return "";
}

export function registrarProveedores(obtener: Obtener): void {
  for (const lenguaje of ["typescript", "javascript", "python", "rust"]) {
    monaco.languages.registerHoverProvider(lenguaje, {
      async provideHover(modelo, lugar, token) {
        const conexion = obtener(modelo);
        if (!conexion?.capacidades.hoverProvider) return null;
        const version = modelo.getVersionId();
        try {
          const respuesta = await conexion.cliente.solicitar("textDocument/hover", { textDocument: { uri: conexion.uri }, position: posicion(lugar) }, token) as { contents?: unknown; range?: Rango } | null;
          if (!respuesta || token.isCancellationRequested || modelo.isDisposed() || modelo.getVersionId() !== version) return null;
          const contenido = textoHover(respuesta.contents);
          return contenido ? { contents: [{ value: contenido }], ...(respuesta.range ? { range: rango(respuesta.range) } : {}) } : null;
        } catch { return null; }
      },
    });
    monaco.languages.registerCompletionItemProvider(lenguaje, {
      triggerCharacters: [".", ":"],
      async provideCompletionItems(modelo, lugar, _contexto, token) {
        const conexion = obtener(modelo);
        if (!conexion?.capacidades.completionProvider) return { suggestions: [] };
        const version = modelo.getVersionId();
        try {
          const respuesta = await conexion.cliente.solicitar("textDocument/completion", { textDocument: { uri: conexion.uri }, position: posicion(lugar) }, token) as { items?: unknown[]; isIncomplete?: boolean } | unknown[] | null;
          if (token.isCancellationRequested || modelo.isDisposed() || modelo.getVersionId() !== version) return { suggestions: [] };
          const items = Array.isArray(respuesta) ? respuesta : respuesta?.items ?? [];
          const palabra = modelo.getWordUntilPosition(lugar);
          const predeterminado = { startLineNumber: lugar.lineNumber, endLineNumber: lugar.lineNumber, startColumn: palabra.startColumn, endColumn: palabra.endColumn };
          const suggestions: monaco.languages.CompletionItem[] = [];
          for (const valor of items) {
            if (!valor || typeof valor !== "object") continue;
            const item = valor as { label?: unknown; detail?: unknown; insertText?: unknown; insertTextFormat?: number; kind?: number; textEdit?: { range?: Rango; newText?: string }; sortText?: string; filterText?: string; additionalTextEdits?: unknown; command?: unknown };
            if (typeof item.label !== "string" || item.additionalTextEdits || item.command || (item.textEdit && !item.textEdit.range)) continue;
            // LSP usa índices distintos; se conserva la descripción aunque no haya icono específico.
            suggestions.push({ label: item.label, kind: monaco.languages.CompletionItemKind.Text,
              insertText: typeof item.textEdit?.newText === "string" ? item.textEdit.newText : typeof item.insertText === "string" ? item.insertText : item.label,
              range: item.textEdit?.range ? rango(item.textEdit.range) : predeterminado,
              ...(typeof item.detail === "string" ? { detail: item.detail } : {}),
              ...(item.insertTextFormat === 2 ? { insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet } : {}),
              ...(item.sortText ? { sortText: item.sortText } : {}), ...(item.filterText ? { filterText: item.filterText } : {}),
            });
          }
          return { suggestions, incomplete: !Array.isArray(respuesta) && !!respuesta?.isIncomplete };
        } catch { return { suggestions: [] }; }
      },
    });
  }
}

export function publicarDiagnosticos(modelo: monaco.editor.ITextModel, diagnosticos: unknown[]): void {
  const markers: monaco.editor.IMarkerData[] = [];
  for (const valor of diagnosticos) {
    if (!valor || typeof valor !== "object") continue;
    const d = valor as { range?: Rango; message?: unknown; severity?: number; source?: unknown };
    if (!d.range?.start || !d.range.end || typeof d.message !== "string") continue;
    markers.push({ ...rango(d.range), message: d.message,
      severity: d.severity === 1 ? monaco.MarkerSeverity.Error : d.severity === 2 ? monaco.MarkerSeverity.Warning : d.severity === 3 ? monaco.MarkerSeverity.Info : monaco.MarkerSeverity.Hint,
      ...(typeof d.source === "string" ? { source: d.source } : {}),
    });
  }
  monaco.editor.setModelMarkers(modelo, "dazt-lsp", markers);
}
