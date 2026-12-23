/**
 * Where a program is when it panics, or when an error leaves it. Zig's generator writes a line of text
 * for each statement into the program (`playground.lines`, compiler/lines.patch): the function's
 * index, the offset in its code, the line, the column, the file and the function's name. The
 * browser's own stack has the functions that run and, but for WebKit's, the offset in each.
 */

/** A place in the code; only the name where the browser tells no more. */
export interface Place {
  /** The function, as the code names it: `main.Circle.area`. */
  name: string;
  at?: { file: string; line: number; column: number };
}

interface Row extends Required<Place> {
  offset: number;
}

const SECTION = "playground.lines";
const ROW = /^(\d+) (\d+) (\d+) (\d+) (.*)\t(.*)$/;
/**
 * `at main.inner (wasm://wasm/0123:wasm-function[30]:0xa6b)`; Firefox:
 * `main.inner@…:wasm-function[30]:0xa6b`; WebKit: `main.inner@wasm-function[30]`.
 */
const FRAME = /^(?:\s*at (.*?) \(|(.*?)@).*wasm-function\[(\d+)\](?::0x([0-9a-f]+))?\)?\s*$/;
/** As WebKit wrote it before: `main.inner@[wasm code]`, `<?>.wasm-function[main.inner]@[wasm code]`. */
const NAMED = /^(?:<\?>\.)?(?:wasm-function\[(.*)\]|(.*?))@\[wasm code\]$/;
/** What Zig adds to the names of functions that it makes of one: `main.show__func_0`. */
const MADE = /__(?:func|anon|struct|union|enum)_\d+/g;
export const shownName = (name: string) => name.replace(MADE, "");
/** The library's own way to a panic's message, and what starts a program or a test. */
const TOP = /^(?:debug|Io|lang|posix|os)\./;
const START = /^(?:start\.|_start$|test_runner\.)/;

/** Reads an unsigned number of a WebAssembly module (LEB128); gives where it ends too. */
function number(bytes: Uint8Array, at: number): [value: number, end: number] {
  let value = 0;
  for (let shift = 0; ; shift += 7) {
    const byte = bytes[at++] ?? 0;
    value += (byte & 0x7f) * 2 ** shift;
    if (byte < 0x80) return [value, at];
  }
}

/** The offsets of the functions' code in a module, in order. */
export function bodies(program: Uint8Array): number[] {
  const found: number[] = [];
  for (let at = 8; at < program.length; ) {
    const [size, start] = number(program, at + 1);
    if (program[at] === 10) {
      let [count, next] = number(program, start);
      for (; count > 0; count--) {
        const [length, body] = number(program, next);
        found.push(body);
        next = body + length;
      }
      return found;
    }
    at = start + size;
  }
  return found;
}

export class Places {
  readonly #imports: number;
  readonly #bodies: number[];
  /** All rows, in the order of the numbers that an error's trace has. */
  readonly #rows: Row[] = [];
  readonly #functions = new Map<number, Row[]>();

  constructor(program: Uint8Array, module: WebAssembly.Module) {
    this.#imports = WebAssembly.Module.imports(module).filter((i) => i.kind === "function").length;
    this.#bodies = bodies(program);
    for (const section of WebAssembly.Module.customSections(module, SECTION))
      for (const text of new TextDecoder().decode(section).split("\n")) {
        const [, index, offset, line, column, file = "", name = ""] = ROW.exec(text) ?? [];
        if (index === undefined) continue;
        const at = { file, line: Number(line), column: Number(column) };
        const row = { offset: Number(offset), name: shownName(name), at };
        this.#rows.push(row);
        const own = this.#functions.get(Number(index));
        if (own) own.push(row);
        else this.#functions.set(Number(index), [row]);
      }
  }

  /** The place that an error's trace gives by its number, from 1. */
  numbered(number: number): Place | undefined {
    return this.#rows[number - 1];
  }

  /**
   * The calls in a browser's stack, the last one first: without the library's own way to the message
   * at the top, and without what starts a program.
   */
  calls(stack: string): Place[] {
    const found: Place[] = [];
    for (const line of stack.split("\n")) {
      const [, chromium, other, index, offset = ""] = FRAME.exec(line) ?? [];
      const [, quoted, plain] = NAMED.exec(line) ?? [];
      const own = chromium ?? other ?? quoted ?? plain;
      if (own === undefined) continue;
      const name = shownName(own.replace(/^[\w-]+\.wasm\./, ""));
      if (START.test(name)) break;
      if (found.length === 0 && TOP.test(name)) continue;
      found.push(this.#row(Number(index), Number.parseInt(offset, 16)) ?? { name });
    }
    return found;
  }

  #row(index: number, at: number): Row | undefined {
    const own = index - this.#imports;
    const offset = at - (this.#bodies[own] ?? Number.NaN);
    return this.#functions.get(own)?.findLast((row) => row.offset <= offset);
  }

  /** The place of the code at an offset of the program. */
  offset(at: number): Place | undefined {
    const own = this.#bodies.findLastIndex((body) => body <= at);
    return this.#row(own + this.#imports, at);
  }
}
