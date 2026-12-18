/**
 * TypeScript 7 in a worker: its official WebAssembly build (`tsc.wasm` of
 * `@typescript/typescript-wasip1-wasm`) driven through `typescript/wasm`, the API's in-process
 * transport, and the synchronous API (`typescript/sync`). Both workers of the TypeScript
 * package start one each. The declaration files of ECMAScript are inside `tsc.wasm`
 * (`bundled:///libs`); the run's environment (../javascript/environment.ts) is a file of the
 * reactor's memory, `/environment.d.ts`.
 *
 * The build is single-threaded and needs neither `SharedArrayBuffer` nor JSPI. Its language
 * server (`tsc --lsp`) would need a blocking read of its input, which a worker without either
 * cannot give, so the workers use the API, which serves what they ask for when they ask.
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
 * The options a document is checked and transpiled with: the newest ECMAScript edition,
 * every file a module (`moduleDetection: force`, so documents never share a scope and
 * top-level `await` works), strict, no DOM and no `@types`.
 */
export const COMPILER_OPTIONS = {
  target: ScriptTarget.ES2026,
  lib: ["lib.es2026.d.ts"],
  module: ModuleKind.ESNext,
  moduleDetection: ModuleDetectionKind.Force,
  strict: true,
  types: [],
  noEmit: true,
  skipLibCheck: true,
};

async function compile(path: string): Promise<WebAssembly.Module> {
  try {
    return await WebAssembly.compileStreaming(fetch(path));
  } catch {
    // Served with another type than application/wasm: compile the bytes.
    return WebAssembly.compile(await (await fetch(path)).arrayBuffer());
  }
}

export interface Compiler {
  api: API;
  transport: WasmTransport;
}

/**
 * Starts `tsc.wasm` (the package's file, or `module` when given: the unit tests), with the
 * environment's declarations in its memory.
 */
export async function startCompiler(module?: WebAssembly.Module): Promise<Compiler> {
  const instance = await instantiateWasm(module ?? (await compile("tsc.wasm")), {
    // The reactor writes only its own failures; they reach the reader as a failed request.
    stdout: () => {},
    stderr: () => {},
  });
  const transport = new WasmTransport({ instance, cwd: "/", useCaseSensitiveFileNames: true });
  transport.setFile(ENVIRONMENT_FILE, ENVIRONMENT);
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
