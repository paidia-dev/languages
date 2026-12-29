/**
 * What the package uses of `qsharp-lang`, Microsoft's Quantum Development Kit for the web.
 * modules/languages/qdk.nix fetches it, and build.ts bundles it. Its own types, which name every message,
 * are in `lib/web/qsc_wasm.d.ts` there.
 */
declare module "qsharp-lang/lib/web/qsc_wasm.js" {
  interface Position {
    line: number;
    /** In UTF-16 units, as LSP counts. */
    character: number;
  }
  interface Range {
    start: Position;
    end: Position;
  }
  interface Place {
    /** The name or address the text was given under; `qsharp-library-source:…` for the kit's library. */
    source: string;
    span: Range;
  }

  export interface Program {
    packageGraphSources: {
      root: { sources: [name: string, text: string][]; languageFeatures: []; dependencies: object };
      packages: object;
      hasManifest: boolean;
    };
    /** What the machine can do beside gates and measurements. */
    profile: "adaptive_rif" | "unrestricted";
    projectType: string;
  }
  export interface Problem {
    range: Range;
    message: string;
    severity: "error" | "warning" | "info" | "hint";
    code?: string;
  }
  export interface Failure {
    /** The file, or `<project>` where no place is at fault. */
    document: string;
    diagnostic: Problem;
    /** Of a program that ran: the error, then a line for each call. */
    stack?: string | null;
  }
  export interface Edit {
    range: Range;
    newText: string;
  }
  export interface WorkspaceEdit {
    changes: [uri: string, edits: Edit[]][];
  }

  export function initSync(init: { module: WebAssembly.Module }): unknown;
  /** Runs the program; `told` gets each event as JSON. Throws after the event that says why. */
  export function runWithNoise(
    program: Program,
    entry: string,
    told: (event: string) => void,
    shots: number,
    /** The chances of an X, a Y and a Z after each gate. */
    pauli: [number, number, number],
    loss: number,
  ): boolean;
  /** Throws JSON, a list of `Failure`. */
  export function get_circuit(
    program: Program,
    operation: undefined,
    config: {
      generationMethod: "static" | "simulate";
      maxOperations: number;
      maxLoopIterations: number;
      sourceLocations: boolean;
      groupByScope: boolean;
    },
  ): Circuit;
  export function get_library_source_content(path: string): string | undefined;

  export interface Circuit {
    qubits: { id: number }[];
    /** Its columns from left to right. */
    componentGrid: { components: Gate[] }[];
  }
  export interface Gate {
    kind: "unitary" | "measurement" | "ket";
    gate: string;
    args?: string[];
    isAdjoint?: boolean;
    targets?: Wire[];
    controls?: Wire[];
    /** The qubits that a measurement or a reset is of. */
    qubits?: Wire[];
    /** A box that runs only where its `controls`, results, are as its name says. */
    isConditional?: boolean;
    /** What a box stands for. */
    children?: Circuit["componentGrid"];
    metadata?: { source?: { file: string; line: number; column: number } };
  }
  export interface Wire {
    qubit: number;
    /** The wire is that of a measurement's result. */
    result?: number;
  }

  export class DebugService {
    /** What is wrong with the program, or an empty text. */
    load_program(program: Program, entry: undefined): string;
    get_breakpoints(name: string): { spans: { id: number }[] };
    /** `id`: 0 at a breakpoint, 1 to 3 at another place, 4 after the last, 5 when the program failed. */
    eval_next(told: (event: string) => void, breakpoints: Uint32Array): { id: number };
    /** The innermost call is the last. */
    get_stack_frames(): { frames: { location: Place }[] };
    get_locals(frame: number): { variables: { name: string; value: string }[] };
    /** The states whose amplitude is not zero. */
    capture_quantum_state(): { entries: { name: string; value: string }[] };
  }

  export class LanguageService {
    start_update_loop(
      problems: (uri: string, version: number | undefined, found: Problem[]) => void,
      tests: (found: unknown[]) => void,
      host: Record<string, (...given: string[]) => Promise<unknown>>,
      rest: () => Promise<void>,
    ): Promise<void>;
    update_document(uri: string, version: number, text: string, language: string): void;
    wait_for_document_version(uri: string, version: number, ms: number): Promise<string>;
    get_hover(uri: string, at: Position): { contents: string } | undefined;
    get_completions(
      uri: string,
      at: Position,
    ): {
      items: {
        label: string;
        kind: string;
        sortText?: string;
        detail?: string;
        additionalTextEdits?: Edit[];
      }[];
    };
    get_definition(uri: string, at: Position): Place | undefined;
    get_references(uri: string, at: Position, declaration: boolean): Place[];
    get_signature_help(uri: string, at: Position): SignatureHelp | undefined;
    prepare_rename(uri: string, at: Position): Edit | undefined;
    get_rename(uri: string, at: Position, name: string): WorkspaceEdit;
    get_format_changes(uri: string): Edit[];
    get_code_actions(
      uri: string,
      range: Range,
    ): { title: string; edit?: WorkspaceEdit; kind?: string; isPreferred?: boolean }[];
  }
  interface SignatureHelp {
    signatures: {
      label: string;
      documentation: string;
      parameters: { label: [number, number]; documentation: string }[];
    }[];
    activeSignature: number;
    activeParameter: number;
  }
}

declare module "qsharp-lang/ux/circuit-vis/sqore.ts" {
  /** Microsoft's drawing of a circuit. `renderDepth`: how many boxes in each other are drawn open. */
  export class Sqore {
    constructor(circuits: { version: 2; circuits: unknown[] }, options: { renderDepth: number });
    draw(container: unknown): void;
  }
}

declare module "qsharp-lang/ux/circuit-vis/utils.ts" {
  import type { Circuit, Gate } from "qsharp-lang/lib/web/qsc_wasm.js";
  /** The gate at a `data-location` of the drawing: `0,0-1,0` is one in a box. */
  export function findOperation(
    grid: Circuit["componentGrid"],
    location: string | null,
  ): Gate | null;
}

declare module "qsharp-lang/ux/qsharp-circuit.css?inline" {
  const sheet: string;
  export default sheet;
}
