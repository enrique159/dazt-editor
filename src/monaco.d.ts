/** Declaraciones para los subpaths ESM de monaco-editor (núcleo + básicos). */

declare module "monaco-editor/editor/editor.api" {
  export * from "monaco-editor";
}

declare module "monaco-editor/basic-languages/monaco.contribution" {
  const _: unknown;
  export default _;
}

declare module "monaco-editor/editor/contrib/find/browser/findController";
declare module "monaco-editor/editor/contrib/hover/browser/hoverContribution";
declare module "monaco-editor/editor/contrib/suggest/browser/suggestController";

declare global {
  interface Window {
    MonacoEnvironment?: {
      getWorker: (moduleId: string, label: string) => Worker;
    };
  }
}
