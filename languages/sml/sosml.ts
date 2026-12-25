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

/** How many characters a printed value may still take. */
export interface Counter {
  charactersLeft: number;
}

/** A number of SML: an int, a word or a real. */
export interface NumberValue extends Value {
  value: number;
  pcToString(state: State | undefined, counter: Counter): string;
  /** Below 0, 0 or above 0, as `this` is less than `other`, equal or greater; `NaN`: none of them. */
  compareTo(other: NumberValue): number;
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
  setValue(name: string, type: Type, status: number): void;
}

/** The values of the names a state or a structure binds. */
export interface DynamicBasis {
  structureEnvironment: Record<string, DynamicBasis>;
  setValue(name: string, value: Value, status: number): void;
}

/** A function SOSML calls: its value, whether that is an exception it raised, and warnings. */
export interface PredefinedFunction extends Value {
  apply(argument: Value): [Value, boolean, Warning[]];
}

/** The types of a `Warning` that is none: what `print` wrote; what basis.ts writes to `stdErr`. */
export const STDOUT = -2;
export const STDERR = -3;

export interface Warning {
  /** STDOUT, STDERR; -1 and up: a warning. */
  type: number;
  message: string;
}

export interface State {
  id: number;
  parent: State | undefined;
  staticBasis: StaticBasis;
  dynamicBasis: DynamicBasis;
  getWarnings(): Warning[];
  setStaticStructure(name: string, structure: StaticBasis): void;
  setDynamicStructure(name: string, structure: DynamicBasis): void;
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
  StaticBasis: new (...environments: [object, object, object, object, object]) => StaticBasis;
  DynamicBasis: new (...environments: [object, object, object, object, object]) => DynamicBasis;
  Types: {
    CustomType: new (name: string) => Type;
    FunctionType: new (parameter: Type, result: Type) => Type;
    TupleType: new (parts: Type[]) => Type & { simplify(): Type };
  };
  Values: {
    Integer: new (value: number) => NumberValue;
    Word: new (value: number) => NumberValue;
    Real: new (value: number) => NumberValue;
    BoolValue: new (value: boolean) => Value;
    StringValue: new (value: string) => Value;
    RecordValue: new () => Value & { getValue(label: string): Value };
    PredefinedFunction: new (
      name: string,
      apply: PredefinedFunction["apply"],
    ) => PredefinedFunction;
    FunctionValue: {
      prototype: { compute(stack: unknown[], argument: Value, state: State): void };
    };
  };
}
