/**
 * What the package uses of rustledger, an implementation of Beancount.
 * modules/languages/beancount.nix fetches it, and build.ts bundles it.
 */
declare module "@rustledger/wasm" {
  export interface Amount {
    number: string;
    currency: string;
  }
  export interface Position {
    units: Amount;
    /** What each unit cost. */
    cost?: Amount;
  }
  export type Value =
    | null
    | string
    | number
    | boolean
    | Amount
    | Position
    | { positions: Position[] }
    | Value[];
  /** Lines and columns count from 1, and columns in characters. An error of the whole ledger has no line. */
  export interface LedgerError {
    message: string;
    code: string | null;
    hint: string | null;
    line: number | null;
    column: number | null;
    end_line: number | null;
    end_column: number | null;
    severity: "error" | "warning";
  }
  export interface Result {
    columns: string[];
    rows: Value[][];
    errors: LedgerError[];
  }
  /** Lines and characters count from 0. */
  export interface Place {
    start_line: number;
    start_character: number;
    end_line: number;
    end_character: number;
  }
  export class ParsedLedger {
    constructor(source: string);
    free(): void;
    getErrors(): LedgerError[];
    getOptions(): { operating_currencies: string[] };
    getDirectives(): { type: string; name?: string; query_string?: string }[];
    getDocumentSymbols(): { name: string; range: Place }[];
    query(query: string): Result;
    format(): { formatted: string | null };
    getHoverInfo(line: number, character: number): { contents: string; range?: Place } | null;
    getDefinition(line: number, character: number): { line: number; character: number } | null;
    getReferences(line: number, character: number): { references: { range: Place }[] } | null;
    getCompletions(
      line: number,
      character: number,
    ): {
      completions: { label: string; kind: string; detail?: string; insert_text?: string }[];
      context: string;
    };
  }
  export function initSync(options: { module: WebAssembly.Module }): unknown;
  export function bqlCompletions(
    query: string,
    cursor: number,
  ): { completions: { text: string; category: string; description?: string }[] };
}
