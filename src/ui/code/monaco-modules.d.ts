declare module "monaco-editor/esm/vs/editor/edcore.main" {
  export * from "monaco-editor/esm/vs/editor/editor.api";
}

declare module "monaco-editor/esm/vs/language/json/monaco.contribution" {
  import type * as Monaco from "monaco-editor";
  export const jsonDefaults: typeof Monaco.json.jsonDefaults;
  export const getWorker: typeof Monaco.json.getWorker;
}
