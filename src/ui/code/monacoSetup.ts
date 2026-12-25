import { loader } from "@monaco-editor/react";
import type * as Monaco from "monaco-editor";
import * as monaco from "monaco-editor/esm/vs/editor/edcore.main";
import { jsonDefaults } from "monaco-editor/esm/vs/language/json/monaco.contribution";
import EditorWorker from "monaco-editor/esm/vs/editor/editor.worker?worker&inline";
import JsonWorker from "monaco-editor/esm/vs/language/json/json.worker?worker&inline";
import { buildJsonUiSchema } from "./jsonUiSchema";
import { registerVsCodeDarkModernTheme } from "./vscodeTheme";

const SCHEMA_URI = "inmemory://jsonforge/bedrock-ui.schema.json";

let initPromise: Promise<typeof Monaco> | null = null;

function configureWorkers(): void {
  const globalSelf = self as unknown as {
    MonacoEnvironment?: {
      getWorker(_workerId: string, label: string): Worker;
    };
  };

  // Inline blob workers avoid file:// SecurityError in packaged Electron and
  // relative asset issues when the web build is hosted under a sub path.
  globalSelf.MonacoEnvironment = {
    getWorker(_workerId: string, label: string): Worker {
      if (label === "json") return new JsonWorker();
      return new EditorWorker();
    }
  };
}

/** Updates Monaco's JSON schema from the current ElementRegistry. */
export function refreshJsonUiSchema(): void {
  jsonDefaults.setDiagnosticsOptions({
    validate: true,
    allowComments: true,
    comments: "ignore",
    trailingCommas: "ignore",
    enableSchemaRequest: false,
    schemaValidation: "warning",
    schemas: [
      {
        uri: SCHEMA_URI,
        fileMatch: ["*"],
        schema: buildJsonUiSchema()
      }
    ]
  });
}

/**
 * Configures Monaco to load strictly from the local bundle, never from CDN,
 * and initializes the VS Code Dark Modern theme and Bedrock JSON UI schema.
 */
export function initMonaco(): Promise<typeof Monaco> {
  if (initPromise) return initPromise;

  initPromise = Promise.resolve()
    .then(async () => {
      configureWorkers();
      loader.config({ monaco: monaco as unknown as Parameters<typeof loader.config>[0]["monaco"] });
      const instance = await loader.init();
      registerVsCodeDarkModernTheme(instance);
      refreshJsonUiSchema();
      return instance as unknown as typeof Monaco;
    })
    .catch(err => {
      initPromise = null;
      throw err;
    });

  return initPromise;
}
