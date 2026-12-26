/**
 * jslogo, as both workers use it: `jslogo.js` from the package's files, with the places in the
 * text that its errors lack. The interpreter runs a list of words by calling its own `execute`
 * and, for each command, `dispatch`, which hosts may replace. Here both also keep track of which
 * words of the text are being run, so an error gets the place of its command, and of the
 * procedure calls it came through.
 */
import { inside, isInfix, type Token, tokenize } from "./tokens.ts";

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
const TOO_DEEP =
  "Too many calls inside each other: procedures and lists run at most 20,000 deep. For a loop without such an end, use REPEAT or FOREVER";

/**
 * How many lists begin inside each other before one lets go of JavaScript's stack: a procedure
 * whose first command is its own call would fill it long before `DEEPEST`.
 */
const AT_ONCE = 50;

/** What jslogo says where a command's input is missing, without the command. */
const NO_INPUT = "Unexpected end of instructions";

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
  /** The words in each list of the text: a loop's list is read again each time round. */
  const lists = new WeakMap<Token, Token[]>();
  const running: { size: number; tokens: Token[] | undefined }[] = [];
  /** The inputs of the command that runs: a list among them may be what it executes. */
  let inputs: Token[] = [];
  /** The lists that are on JavaScript's stack now. */
  let stacked = 0;

  const find = (statements: Statements): Token[] | undefined => {
    if (running.length === 0) {
      const { tokens } = tokenize(text);
      return sameWords(statements, tokens) ? tokens : undefined;
    }
    for (const list of inputs) {
      if (list.kind !== "list") continue;
      const tokens = lists.get(list) ?? inside(text, list);
      lists.set(list, tokens);
      if (sameWords(statements, tokens)) return tokens;
    }
    return undefined;
  };

  logo.execute = async (statements, options) => {
    if (running.length > DEEPEST) throw new Error(TOO_DEEP);
    if (stacked >= AT_ONCE) await undefined;
    const tokens = places.get(statements) ?? find(statements);
    if (tokens) places.set(statements, tokens);
    running.push({ size: statements.length, tokens });
    // The interpreter takes the words it has read off a copy of its own, which this makes for it.
    const rest = statements.slice();
    try {
      let ran: Promise<unknown>;
      stacked++;
      try {
        ran = execute(Object.assign([], { slice: () => rest }), options);
      } finally {
        stacked--;
      }
      return await ran;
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
    /** `began`: the inputs are read, and the command runs. */
    const placed = (error: unknown, began: boolean) => {
      if (isError(error) && error.message === NO_INPUT) {
        const last = rest.length === 0 ? list?.tokens?.at(-1) : undefined;
        const lacks = last?.kind === "word" && isInfix(last.text) ? last : command;
        error.message = `Not enough inputs for ${lacks?.text.toUpperCase() ?? name.toUpperCase()}`;
        if (lacks) error.at ??= lacks;
      }
      if (isError(error) && command) {
        error.at ??= command;
        error.calls ??= [];
        if (began && logo.routines.get(name)?.block) error.calls.push(command);
      }
      return error;
    };
    let run: () => unknown;
    try {
      run = dispatch(name, rest, natural);
    } catch (error) {
      throw placed(error, false);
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
        throw placed(error, true);
      } finally {
        inputs = before;
      }
    };
  };
  return places;
}

/** A program ended from outside. */
class Stopped extends Error {}
export const isStopped = (error: unknown): boolean => error instanceof Stopped;

/** Gives what ends whatever `logo` runs, now and later. `bye` alone misses a loop round nothing. */
export function stopper(logo: Logo): () => void {
  const execute = logo.execute;
  let stopped = false;
  logo.execute = (statements, options) =>
    stopped ? Promise.reject(new Stopped()) : execute(statements, options);
  return () => {
    stopped = true;
    logo.bye();
  };
}

/** What of a turtle is used here. */
export interface Turtle {
  x: number;
  y: number;
  /** Where it looks, in radians. */
  r: number;
  move(distance: number): void;
  position: [number | undefined, number | undefined];
}

/**
 * The farthest step, in turtle steps. jslogo goes round the canvas once for each of its widths, and
 * without end where a number is too large to have that width taken off it.
 */
const FARTHEST = 1e7;

interface Scope {
  importScripts(path: string): void;
  LogoInterpreter: new (turtle: object, stream: Stream) => Logo;
  CanvasTurtle: new (canvas: object, turtle: object, width: number, height: number) => Turtle;
  requestAnimationFrame: (callback: () => void) => number;
}

/** jslogo's classes, which its scripts put on the global scope. */
export function loadLogo() {
  const scope = globalThis as unknown as Scope;
  // A turtle draws itself again at each frame of the screen: here when it is asked to.
  let frame = () => {};
  scope.requestAnimationFrame = (callback) => {
    frame = callback;
    return 0;
  };
  scope.importScripts("jslogo.js");
  const { LogoInterpreter, CanvasTurtle } = scope;

  return {
    LogoInterpreter,
    /** A turtle that draws lines on `canvas`, and by `show` itself on `over`. */
    newTurtle(canvas: object, over: object, width: number, height: number) {
      const turtle = new CanvasTurtle(canvas, over, width, height);
      const show = frame;
      const near = (step = 0) => {
        if (Math.abs(step) > FARTHEST) throw new Error(`A turtle cannot go as far as ${step}`);
      };
      const move = turtle.move.bind(turtle);
      turtle.move = (distance) => {
        near(distance);
        move(distance);
      };
      const { set } = Object.getOwnPropertyDescriptor(
        CanvasTurtle.prototype,
        "position",
      ) as Required<PropertyDescriptor>;
      Object.defineProperty(turtle, "position", {
        get: () => [turtle.x, turtle.y],
        set: (to: Turtle["position"]) => {
          to.forEach(near);
          set.call(turtle, to);
        },
      });
      return { turtle, show };
    },
  };
}
