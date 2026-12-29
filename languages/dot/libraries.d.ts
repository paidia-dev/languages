/** The parts used of the npm packages that modules/languages/dot.nix fetches. */

declare module "@viz-js/viz" {
  export interface Message {
    level?: "error" | "warning";
    message: string;
  }
  export interface Viz {
    /** One layout, written in each of the formats. */
    renderFormats<F extends string>(
      text: string,
      formats: F[],
      options: { engine: string },
    ): { status: "success" | "failure"; output?: Record<F, string>; errors: Message[] };
  }
  export function instance(): Promise<Viz>;
}

declare module "dot-language-support" {
  import type { CompletionItem, Diagnostic, Position, Range } from "@paidia/worker";
  import type { TextDocument } from "vscode-languageserver-textdocument";

  type Edit = { range: Range; newText: string };
  type Changes = { changes: Record<string, Edit[]> };
  export const syntaxKind: { readonly NodeStatement: number };
  export interface SyntaxNode {
    readonly kind: number;
    /** From the end of the word before: `skipTrivia` finds the first letter. */
    readonly pos: number;
    readonly end: number;
    readonly parent?: SyntaxNode;
    /** The semicolon that ends a statement, which `end` counts in. */
    readonly terminator?: SyntaxNode;
  }
  export function skipTrivia(text: string, pos: number): number;
  /** The parsed text, with its nodes. */
  export interface SourceFile {
    readonly symbols?: Map<
      string,
      { name: string; firstMention: SyntaxNode; references?: SyntaxNode[] }
    >;
  }
  export interface DocumentSymbol {
    name: string;
    selectionRange: Range;
    children: DocumentSymbol[];
  }
  export interface LanguageService {
    parseDocument(document: TextDocument): SourceFile;
    validateDocument(document: TextDocument, file: SourceFile): Diagnostic[];
    hover(
      document: TextDocument,
      file: SourceFile,
      position: Position,
    ): { contents: string } | undefined;
    getCompletions(
      document: TextDocument,
      file: SourceFile,
      position: Position,
    ): CompletionItem[] | undefined;
    findDefinition(
      document: TextDocument,
      file: SourceFile,
      position: Position,
    ): { uri: string; range: Range } | undefined;
    findReferences(
      document: TextDocument,
      file: SourceFile,
      position: Position,
      context: { includeDeclaration: boolean },
    ): { uri: string; range: Range }[];
    getDocumentHighlights(
      document: TextDocument,
      file: SourceFile,
      position: Position,
    ): { range: Range; kind?: 1 | 2 | 3 }[];
    /** The name at a position, without its quotes: a node's or nothing. */
    prepareRename(
      document: TextDocument,
      file: SourceFile,
      position: Position,
    ): { range: Range; placeholder: string } | undefined;
    renameSymbol(
      document: TextDocument,
      file: SourceFile,
      position: Position,
      newName: string,
    ): Changes | undefined;
    getDocumentSymbols(document: TextDocument, file: SourceFile): DocumentSymbol[];
    getFoldingRanges(
      document: TextDocument,
      file: SourceFile,
    ): { startLine: number; endLine: number }[];
    getCodeActions(
      document: TextDocument,
      file: SourceFile,
      range: Range,
      context: { diagnostics: Diagnostic[] },
    ): { title: string; kind?: string; edit?: Changes; diagnostics?: Diagnostic[] }[] | undefined;
  }
  export function createService(): LanguageService;
}
