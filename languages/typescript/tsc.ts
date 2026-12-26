/**
 * TypeScript 7 in a worker through its API: its official WebAssembly build (`tsc.wasm` of
 * `@typescript/typescript-wasip1-wasm`) driven through `typescript/wasm`, the API's in-process
 * transport, and the synchronous API (`typescript/sync`). The run worker starts one for
 * `transpileModule`, and so does the language worker of a browser without JSPI (./lsp.ts),
 * where TypeScript's own server (./server.ts) cannot wait for its input. The declaration
 * files of ECMAScript are inside `tsc.wasm` (`bundled:///libs`); the run's environment
 * (../javascript/environment.ts) is a file of the reactor's memory, `/environment.d.ts`.
 */
import type { Diagnostic } from "@paidia/worker";
import {
  API,
  type Diagnostic as CompilerDiagnostic,
  DiagnosticCategory,
  flattenDiagnosticMessage,
  ModuleDetectionKind,
  ModuleKind,
  ScriptTarget,
} from "typescript-7/sync";
import { instantiateWasm, WasmTransport } from "typescript-7/wasm";
import { ENVIRONMENT } from "../javascript/environment.ts";

export { version } from "typescript-7";

export const ENVIRONMENT_FILE = "/environment.d.ts";

/**
 * The options a document is checked and transpiled with: the newest ECMAScript edition and what
 * the supported browsers have of the next (`Temporal`), every file a module (`moduleDetection:
 * force`, so documents never share a scope and top-level `await` works), strict, no DOM and no
 * `@types`.
 */
export const COMPILER_OPTIONS = {
  target: ScriptTarget.ES2026,
  lib: ["lib.esnext.d.ts"],
  module: ModuleKind.ESNext,
  moduleDetection: ModuleDetectionKind.Force,
  strict: true,
  // For the files beside the code: `import "./greet.ts"`, as Node.js has it, and JavaScript's and JSON's.
  allowImportingTsExtensions: true,
  allowJs: true,
  resolveJsonModule: true,
  // The run compiles each file alone: what it cannot leave out so is marked, as `export { AType } from`.
  isolatedModules: true,
  types: [],
  noEmit: true,
  skipLibCheck: true,
};

export interface Compiler {
  api: API;
  transport: WasmTransport;
}

/**
 * Starts `tsc.wasm` (the package's file, or `module` when given: the unit tests), with the
 * environment's declarations and `files` (by path) in its memory.
 */
export async function startCompiler({
  module,
  files = new Map(),
}: {
  module?: WebAssembly.Module;
  files?: ReadonlyMap<string, string>;
} = {}): Promise<Compiler> {
  const instance = await instantiateWasm(
    module ?? (await WebAssembly.compileStreaming(fetch("tsc.wasm"))),
    {
      // The reactor writes only its own failures; they reach the reader as a failed request.
      stdout: () => {},
      stderr: () => {},
    },
  );
  const transport = new WasmTransport({ instance, cwd: "/", useCaseSensitiveFileNames: true });
  transport.setFile(ENVIRONMENT_FILE, ENVIRONMENT);
  for (const [path, text] of files) transport.setFile(path, text);
  return { api: new API({ transport }), transport };
}

const SEVERITY: Record<DiagnosticCategory, Diagnostic["severity"]> = {
  [DiagnosticCategory.Error]: 1,
  [DiagnosticCategory.Warning]: 2,
  [DiagnosticCategory.Message]: 3,
  [DiagnosticCategory.Suggestion]: 4,
};

/** A compiler's diagnostic as LSP's: its place is the compiler's line and UTF-16 column. */
export function toDiagnostic(d: CompilerDiagnostic): Diagnostic {
  const start = d.startPosition ?? { line: 0, character: 0 };
  return {
    range: { start, end: d.endPosition ?? start },
    severity: SEVERITY[d.category as DiagnosticCategory] ?? 1,
    source: "ts",
    code: d.code,
    message: flattenDiagnosticMessage(d, "\n"),
  };
}
