/**
 * What a package asks of a virtual machine of Erlang's: one request at a time to
 * `playground.erl`, in JSON, on either of the two (atomvm.ts, popcorn.ts).
 */
import { endedWith } from "../ended.ts";

export type Stream = "stdout" | "stderr";

export type Request =
  // `core` and `asm` are Erlang's, `quoted` and `format` Elixir's.
  | ({ do: "check" | "core" | "asm" | "quoted" | "format"; file: string } & Program)
  | ({
      do: "run";
      file: string;
      /** The whole input; null: the reader is asked for each line (`Io.input`). */
      stdin: string | null;
      argv: string[];
      /** Elixir: a page's tests, which run after the program; each line of their report begins with `mark`. */
      tests?: string;
      mark?: string;
    } & Program);

/** The reader's code, and the text its page puts before it, which counts as another file. */
export interface Program {
  text: string;
  hidden?: string;
}

/** A place of the compiler's: lines and columns count from 1, 0 where it gives none. */
export interface Finding {
  line: number;
  column: number;
  severity: 1 | 2;
  message: string;
  /** The place is in the text before the reader's code. */
  hidden?: boolean;
}

export interface Answer {
  /** `compile`: the text does not compile. `nothing`: it has no function to start. */
  status?: "ok" | "error" | "compile" | "nothing";
  /** What the language says of the failure, or the text asked for. */
  text?: string;
  /** The program ended itself with this status, which is not 0. */
  halted?: number;
  /** What the compiler found, or where in the program an exception began. */
  diagnostics?: Finding[];
  /** What is wrong with the page's tests, outside of any test. */
  tests?: string;
  /** `playground.erl` itself failed. */
  error?: string;
}

/** What a program reaches while it runs. */
export interface Io {
  /** Takes what it writes. */
  write(stream: Stream, bytes: Uint8Array): void;
  /** Gives the reader's next line, or null at the end; one that fails is of a run that has ended. */
  input?(): Promise<string | null>;
}

export interface Machine {
  /** Answers a request. One at a time: the next waits for this one's answer. */
  ask(request: Request, io?: Io): Promise<Answer>;
  /** Ends the virtual machine at once, whatever it does; an open `ask` may get no answer. Never throws. */
  end(): void;
  /** Another one starts sooner than this one answers a request nobody waits for any more. */
  readonly light: boolean;
}

/**
 * The virtual machine ended by itself: with a status, as `halt` leaves it, or because it could not
 * go on, for want of memory most often. The message is for the reader.
 */
export class Halted extends Error {
  constructor(how: number | string) {
    super(typeof how === "number" ? endedWith(how) : how);
    this.normal = how === 0;
  }
  readonly normal: boolean;
}
