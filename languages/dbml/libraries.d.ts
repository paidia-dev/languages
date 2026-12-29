/** The parts used of the npm packages that modules/languages/dbml.nix fetches; build.ts names the files. */

declare module "@dbml/parse" {
  export interface MonacoRange {
    startLineNumber: number;
    startColumn: number;
    endLineNumber: number;
    endColumn: number;
  }
  export interface MonacoPosition {
    lineNumber: number;
    column: number;
  }
  /** What the services use of Monaco's `ITextModel`. */
  export interface Model {
    uri: string;
    getOffsetAt(position: MonacoPosition): number;
  }
  export interface Diagnostic {
    type: "error" | "warning" | "info";
    text: string;
    explanation?: string;
    /** From 1. */
    startRow: number;
    startColumn: number;
    endRow: number;
    endColumn: number;
    quickFixes?: {
      title: string;
      isPreferred?: boolean;
      edits: { start: number; end: number; newText: string }[];
    }[];
  }
  export interface Place {
    range: MonacoRange;
  }
  interface Placed {
    schemaName: string | null;
    token: { start: { offset: number }; end: { offset: number } };
  }
  export interface RawDb {
    tables: (Placed & { name: string })[];
    refs: { endpoints: (Placed & { tableName: string })[] }[];
  }
  /** The path of the one file, `/main.dbml`. */
  export const DEFAULT_ENTRY: object;
  export class MemoryProjectLayout {
    setSource(file: object, text: string): void;
  }
  export class Compiler {
    constructor(layout: MemoryProjectLayout);
    parse: { rawDb(file: object): RawDb | undefined };
    initMonacoServices(): {
      diagnosticsProvider: { provideDiagnostics(file: object): Diagnostic[] };
      definitionProvider: {
        provideDefinition(model: Model, position: MonacoPosition): Place | Place[];
      };
      referenceProvider: { provideReferences(model: Model, position: MonacoPosition): Place[] };
      autocompletionProvider: {
        provideCompletionItems(
          model: Model,
          position: MonacoPosition,
        ): {
          suggestions: {
            label: string;
            insertText: string;
            insertTextRules?: number;
            kind: number;
            sortText?: string;
          }[];
        };
      };
    };
  }
}

declare module "@dbml/core/database" {
  export interface Endpoint {
    schemaName: string | null;
    tableName: string;
    fieldNames: string[];
    relation: string;
  }
  export interface Table {
    name: string;
    note: string | null;
    fields: {
      name: string;
      type: { schemaName: string | null; type_name: string };
      pk?: boolean;
      note: string | null;
    }[];
    indexes: { pk?: boolean; columns: { value: string }[] }[];
  }
  export interface Schema {
    name: string;
    tables: Table[];
    tableGroups: { name: string; tables: { schemaName: string; tableName: string }[] }[];
    refs: { endpoints: [Endpoint, Endpoint] }[];
  }
  export default class Database {
    constructor(raw: object);
    export(): { schemas: Schema[] };
    normalize(): object;
  }
}
declare module "@dbml/core/postgres" {
  const exporter: { export(database: object): string };
  export default exporter;
}
declare module "@dbml/core/mysql" {
  export { default } from "@dbml/core/postgres";
}
declare module "@dbml/core/mssql" {
  export { default } from "@dbml/core/postgres";
}
declare module "@dbml/core/oracle" {
  export { default } from "@dbml/core/postgres";
}
