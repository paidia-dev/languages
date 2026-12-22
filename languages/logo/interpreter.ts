/**
 * jslogo, as both workers use it: `jslogo.js` from the package's files, with the places in the
 * text that its errors lack. The interpreter runs a list of words by calling its own `execute`
 * and, for each command, `dispatch`, which hosts may replace. Here both also keep track of which
 * words of the text are being run, so an error gets the place of its command, and of the
 * procedure calls it came through.
 */
import { inside, type Token, tokenize } from "./tokens.ts";

export type Statements = unknown[];

export interface Routine {
  /** How many inputs it takes; `default` is also how many are read without parentheses. */
  minimum: number;
  default: number;
  maximum: number;
  primitive?: boolean;
  /** Of a procedure of the program. */
  block?: Statements;
  inputs?: string[];
}

export interface Logo {
  routines: {
    get(name: string): Routine | undefined;
    set(name: string, routine: Routine): void;
    keys(): string[];
  };
  execute(statements: Statements, options?: object): Promise<unknown>;
  dispatch(name: string, rest: Statements, natural: boolean): () => unknown;
  run(text: string, options?: object): Promise<unknown>;
  /** Ends the running program at its next command. */
  bye(): void;
}

/** Where jslogo prints and reads (its index.js). */
export interface Stream {
  read(prompt?: string): Promise<string>;
  write(...texts: string[]): void;
  clear(): void;
  color: string;
  textsize: number;
  font: string;
}

/** An error at a place of the text. */
export interface Failure {
  message: string;
  /** The command that failed. */
  at?: Token;
  /** The calls of the program's procedures it came through, the innermost first. */
  calls: Token[];
}

/** An error with what is known of its place while it passes through the interpreter. */
type Placed = Error & { at?: Token; calls?: Token[] };

/**
 * How deep lists of statements run inside each other: a procedure that calls itself takes two or
 * three. Beyond, a browser runs out of memory long before the program's time is up.
 */
const DEEPEST = 20_000;

const isError = (error: unknown): error is Placed =>
  error instanceof Error || (error as Error | undefined)?.name === "LogoError";

export function failure(error: unknown): Failure {
  if (!isError(error)) return { message: String(error), calls: [] };
  return {
    message: error.message,
    ...(error.at ? { at: error.at } : {}),
    calls: error.calls ?? [],
  };
}

export const sameWords = (statements: Statements, tokens: Token[]) =>
  statements.length === tokens.length &&
  statements.every((s, i) => typeof s !== "string" || s === tokens[i]?.text);

/**
 * Follows a program as `logo` runs it. With `dry` nothing runs: each command's inputs are read,
 * as the interpreter reads them before it runs the command, and `TO` defines its procedure;
 * `dry` gets each other command with the words of its inputs. Gives where each list of
 * statements stands in the text, to which more may be added.
 */
export function follow(
  logo: Logo,
  text: string,
  dry?: (command: Token, inputs: Token[]) => void,
): WeakMap<Statements, Token[]> {
  const execute = logo.execute.bind(logo);
  const dispatch = logo.dispatch.bind(logo);
  const places = new WeakMap<Statements, Token[]>();
  const running: { size: number; tokens: Token[] | undefined }[] = [];
  /** The inputs of the command that runs: a list among them may be what it executes. */
  let inputs: Token[] = [];

  const find = (statements: Statements): Token[] | undefined => {
    if (running.length === 0) {
      const { tokens } = tokenize(text);
      return sameWords(statements, tokens) ? tokens : undefined;
    }
    for (const list of inputs) {
      if (list.kind !== "list") continue;
      const tokens = inside(text, list);
      if (sameWords(statements, tokens)) return tokens;
    }
    return undefined;
  };

  logo.execute = async (statements, options) => {
    if (running.length > DEEPEST) throw new Error("Too many calls inside each other");
    const tokens = places.get(statements) ?? find(statements);
    if (tokens) places.set(statements, tokens);
    running.push({ size: statements.length, tokens });
    // The interpreter takes the words it has read off a copy of its own, which this makes for it.
    const rest = statements.slice();
    try {
      return await execute(Object.assign([], { slice: () => rest }), options);
    } catch (error) {
      // A value that no command takes: the last word read.
      const last = tokens?.[statements.length - rest.length - 1];
      if (isError(error) && last) error.at ??= last;
      throw error;
    } finally {
      running.pop();
    }
  };

  logo.dispatch = (name, rest, natural) => {
    const list = running.at(-1);
    const index = (list?.size ?? 0) - rest.length - 1;
    // An expression read again from its own text, such as an optional input's, is not in the list.
    const word = list?.tokens?.[index];
    const command = word?.text.toUpperCase() === name.toUpperCase() ? word : undefined;
    const placed = (error: unknown) => {
      if (isError(error) && command) {
        error.at ??= command;
        error.calls ??= [];
        if (logo.routines.get(name)?.block) error.calls.push(command);
      }
      return error;
    };
    let run: () => unknown;
    try {
      run = dispatch(name, rest, natural);
    } catch (error) {
      throw placed(error);
    }
    const own = list?.tokens?.slice(index + 1, list.size - rest.length) ?? [];
    if (name.toUpperCase() === "TO") {
      // The words from after the inputs to END are the procedure's.
      const block = logo.routines.get(own[0]?.text ?? "")?.block;
      if (block) places.set(block, own.slice(own.length - 1 - block.length, -1));
      return run;
    }
    if (dry) {
      if (command) dry(command, own);
      return () => undefined;
    }
    return async () => {
      const before = inputs;
      inputs = own;
      try {
        return await run();
      } catch (error) {
        throw placed(error);
      } finally {
        inputs = before;
      }
    };
  };
  return places;
}

interface Scope {
  importScripts(path: string): void;
  LogoInterpreter: new (turtle: object, stream: Stream) => Logo;
  CanvasTurtle: new (canvas: object, turtle: object, width: number, height: number) => object;
  requestAnimationFrame: (callback: () => void) => number;
}

/** jslogo's classes, which its scripts put on the global scope. */
export function loadLogo(onFrame: (callback: () => void) => void) {
  const scope = globalThis as unknown as Scope;
  // The turtle draws itself again at each frame of the screen: here once, when the run has ended.
  scope.requestAnimationFrame = (callback) => {
    onFrame(callback);
    return 0;
  };
  scope.importScripts("jslogo.js");
  return { LogoInterpreter: scope.LogoInterpreter, CanvasTurtle: scope.CanvasTurtle };
}
