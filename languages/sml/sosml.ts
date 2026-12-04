/**
 * The part of SOSML's API this package uses (`@sosml/interpreter` 1.6.11, the
 * `Interpreter` global that `sosml.js` defines). SOSML ships declarations, but
 * the package loads the script with `importScripts`, not through npm, so the
 * surface is stated here.
 */

export interface Type {
  toString(options?: { showTypeVariablesAsUnicode?: boolean }): string;
}

export interface Value {
  toString(state?: State): string;
}

export interface TypeInformation {
  type: Type;
  constructors: string[];
  arity: number;
  allowsEquality: boolean;
}

/** How a name is bound: a variable, a datatype's constructor, an exception's. */
export const VARIABLE = 0;
export const CONSTRUCTOR = 1;
export const EXCEPTION = 2;

export interface StaticBasis {
  valueEnvironment: Record<string, [Type, number] | undefined>;
  typeEnvironment: Record<string, TypeInformation>;
  structureEnvironment: Record<string, StaticBasis>;
  signatureEnvironment: Record<string, StaticBasis>;
  functorEnvironment: Record<string, unknown>;
  getStructure(name: string): StaticBasis | undefined;
}

export interface Warning {
  /** -2: what `print` wrote; -1 and up: a warning. */
  type: number;
  message: string;
}

export interface State {
  id: number;
  parent: State | undefined;
  staticBasis: StaticBasis;
  getNestedState(): State;
  getStaticChanges(stopId: number): StaticBasis;
  getStaticValue(name: string): [Type, number] | undefined;
  getStaticType(name: string): TypeInformation | undefined;
  getStaticStructure(name: string): StaticBasis | undefined;
  getDynamicValue(name: string): [Value, number] | undefined;
}

export interface Options {
  allowSuccessorML?: boolean;
  disableElaboration?: boolean;
  disableEvaluation?: boolean;
  allowVector?: boolean;
  strictMode?: boolean;
  realEquality?: boolean;
}

export interface InterpretationResult {
  state: State;
  evaluationErrored: boolean;
  /** The exception an evaluation raised and nothing handled. */
  error?: Value;
  warnings: Warning[];
}

/** What the parser keeps while it reads: the index of the next token. */
export interface ParserInstance {
  position: number;
  parseSimpleDeclaration(
    topLevel: boolean,
    structureDeclaration: boolean,
  ): { constructor: { name: string } };
}

export interface Token {
  text: string;
}

export interface Interpreter {
  interpret(text: string, state: State, options: Options): InterpretationResult;
  getFirstState(modules: string[] | undefined, options: Options): State;
  Version: { VERSION: string };
  Lexer: { lex(text: string, options?: Options): Token[] };
  Parser: {
    Parser: new (tokens: Token[], state: State, id: number, options: Options) => ParserInstance;
  };
  Declarations: { EmptyDeclaration: abstract new () => object };
}
