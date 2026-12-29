/**
 * What the package uses of GitHub's libraries for workflows and of `vscode-languageserver`.
 * modules/languages/github-actions.nix fetches them, and build.ts bundles them.
 */
declare module "@actions/expressions/ast" {
  export class Expr {}
  export class Literal extends Expr {
    literal: import("@actions/expressions").data.ExpressionData;
  }
  export class IndexAccess extends Expr {
    expr: Expr;
    index: Expr;
  }
  export class ContextAccess extends Expr {
    name: { lexeme: string };
  }
}

declare module "@actions/expressions" {
  import type { ContextAccess, Expr, IndexAccess } from "@actions/expressions/ast";
  /** A function that expressions may call. */
  export interface FunctionInfo {
    name: string;
    minArgs: number;
    maxArgs: number;
  }
  export namespace data {
    enum Kind {
      Null = 5,
    }
    interface ExpressionData {
      kind: Kind;
      primitive: boolean;
      coerceString(): string;
    }
    class Dictionary implements ExpressionData {
      kind: Kind;
      primitive: false;
      coerceString(): string;
    }
    class BooleanData implements ExpressionData {
      constructor(value: boolean);
      kind: Kind;
      primitive: true;
      coerceString(): string;
    }
    /** For `JSON.stringify` and `JSON.parse`. */
    function replacer(key: string, value: unknown): unknown;
    function reviver(key: string, value: unknown): unknown;
  }
  export class Lexer {
    constructor(text: string);
    lex(): { tokens: unknown[] };
  }
  export class Parser {
    constructor(tokens: unknown[], contexts: string[], functions: FunctionInfo[]);
    /** Throws where the expression is wrong. */
    parse(): Expr;
  }
  export class Evaluator {
    constructor(
      expr: Expr,
      contexts: data.Dictionary,
      functions: Map<string, FunctionInfo & { call(): data.ExpressionData }>,
    );
    evaluate(): data.ExpressionData;
    /** `undefined` for a context that is not there, though its own types do not say so. */
    visitContextAccess(access: ContextAccess): data.ExpressionData | undefined;
    visitIndexAccess(access: IndexAccess): data.ExpressionData;
  }
}

declare module "@actions/expressions/result" {
  import type { data } from "@actions/expressions";
  export function falsy(value: data.ExpressionData): boolean;
}

declare module "@actions/workflow-parser/templates/tokens/token-range" {
  /** Lines and columns count from 1. */
  export interface TokenRange {
    start: { line: number; column: number };
    end: { line: number; column: number };
  }
}

declare module "@actions/workflow-parser/templates/tokens/template-token" {
  import type { TokenRange } from "@actions/workflow-parser/templates/tokens/token-range";
  export class TemplateToken {
    range: TokenRange | undefined;
    /** GitHub's words for what stands here, in Markdown. */
    description: string | undefined;
    definition: { key: string } | undefined;
    definitionInfo: { allowedContext: string[] } | undefined;
    toString(): string;
    /** Every token below `value`, with its parent, its key and all that it stands in. */
    static traverse(
      value: TemplateToken,
      omitKeys?: boolean,
    ): Generator<
      [TemplateToken | undefined, TemplateToken, TemplateToken | undefined, TemplateToken[]]
    >;
  }
}

declare module "@actions/workflow-parser/templates/allowed-context" {
  import type { FunctionInfo } from "@actions/expressions";
  export function splitAllowedContext(allowed: string[]): {
    namedContexts: string[];
    functions: FunctionInfo[];
  };
}

declare module "@actions/workflow-parser/model/workflow-template" {
  import type { BasicExpression, StringToken } from "@actions/workflow-parser";
  import type { TemplateToken } from "@actions/workflow-parser/templates/tokens/template-token";
  /** Each event with its filters, or its inputs. */
  export type EventsConfig = Record<string, unknown>;
  interface AnyJob {
    id: StringToken;
    needs?: StringToken[];
    /** GitHub's own `success()` where the job has none, or none with a status function. */
    if: BasicExpression;
    strategy?: TemplateToken;
  }
  export type WorkflowJob =
    | (AnyJob & { type: "job"; "runs-on"?: TemplateToken; steps: unknown[] })
    | (AnyJob & { type: "reusableWorkflowJob"; ref: StringToken });
  export interface WorkflowTemplate {
    events?: EventsConfig;
    jobs?: WorkflowJob[];
  }
}

declare module "@actions/workflow-parser/model/convert" {
  export enum ErrorPolicy {
    /** Converts what it can of a workflow with mistakes. */
    TryConversion = 1,
  }
}

declare module "@actions/workflow-parser/model/converter/cron" {
  /** `Runs at 05:30, Monday through Friday`. */
  export function getCronDescription(cron: string): string | undefined;
}

declare module "@actions/workflow-parser" {
  import type { ErrorPolicy } from "@actions/workflow-parser/model/convert";
  import type { WorkflowTemplate } from "@actions/workflow-parser/model/workflow-template";
  import type { TemplateToken } from "@actions/workflow-parser/templates/tokens/template-token";
  import type { TokenRange } from "@actions/workflow-parser/templates/tokens/token-range";
  export interface StringToken extends TemplateToken {
    value: string;
  }
  export interface BasicExpression extends TemplateToken {
    expression: string;
    /** The expressions that a text with several of them holds. */
    originalExpressions?: BasicExpression[];
  }
  export interface MappingToken
    extends TemplateToken,
      Iterable<{ key: TemplateToken; value: TemplateToken }> {
    find(key: string): TemplateToken | undefined;
  }
  export interface SequenceToken extends TemplateToken, Iterable<TemplateToken> {}
  export function isBasicExpression(token: TemplateToken): token is BasicExpression;
  export function isMapping(token: TemplateToken): token is MappingToken;
  export function isSequence(token: TemplateToken): token is SequenceToken;
  export function isString(token: TemplateToken): token is StringToken;
  export class NoOperationTraceWriter {}
  export interface TemplateContext {
    errors: { count: number; getErrors(): { rawMessage: string; range?: TokenRange }[] };
  }
  export function parseWorkflow(
    file: { name: string; content: string },
    trace: NoOperationTraceWriter,
  ): { context: TemplateContext; value: TemplateToken | undefined };
  /** Adds what it finds wrong to the errors of `context`. */
  export function convertWorkflowTemplate(
    context: TemplateContext,
    root: TemplateToken,
    files: undefined,
    options: { errorPolicy: ErrorPolicy },
  ): Promise<WorkflowTemplate>;
}

declare module "vscode-languageserver/browser" {
  /** A connection of the language server protocol; the package only passes it on. */
  export interface Connection {
    listen(): void;
  }
  export class BrowserMessageReader {
    constructor(port: MessagePort);
  }
  export class BrowserMessageWriter {
    constructor(port: MessagePort);
  }
  export function createConnection(
    reader: BrowserMessageReader,
    writer: BrowserMessageWriter,
  ): Connection;
}

declare module "@actions/languageserver/connection" {
  import type { Connection } from "vscode-languageserver/browser";
  export function initConnection(connection: Connection): void;
}
