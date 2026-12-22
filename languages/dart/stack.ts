/**
 * Dart's stack traces, from the browser's. The compiled program is one WebAssembly module, and its
 * source map leads from a byte of it to a line of Dart. Chromium and Firefox give that byte for
 * each call. Safari gives the function only, so a call has no line there.
 */

/** A call of the program: what it is in, and where, from 1 as Dart counts, if the browser says it. */
export interface Call {
  name: string;
  uri: string;
  line?: number;
  column?: number;
}

/** A place in the module that the map knows: its byte, and the source, line and column from 0. */
type Place = [byte: number, source: number, line: number, column: number];

const DIGITS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** The places of a map's one line. One without a source has the source -1. */
export function places(mappings: string): Place[] {
  const found: Place[] = [];
  let byte = 0;
  let source = 0;
  let line = 0;
  let column = 0;
  let at = 0;
  const next = (): number => {
    let value = 0;
    for (let shift = 0; ; shift += 5) {
      const digit = DIGITS.indexOf(mappings[at++] ?? "A");
      value += (digit & 31) << shift;
      if (digit < 32) return value & 1 ? -(value >> 1) : value >> 1;
    }
  };
  const more = () => at < mappings.length && mappings[at] !== ",";
  for (; at < mappings.length; at++) {
    byte += next();
    if (!more()) {
      found.push([byte, -1, 0, 0]);
      continue;
    }
    source += next();
    line += next();
    column += next();
    // The name of what is called there: the browser's own names say better where a call is.
    if (more()) next();
    found.push([byte, source, line, column]);
  }
  return found;
}

/** A function of a WebAssembly module: its name, and where its code starts and ends. */
export interface Body {
  name: string;
  start: number;
  end: number;
}

/**
 * The functions of a WebAssembly module by their index. The first are imported and have no code. The
 * compiler names each function.
 */
export function functions(module: Uint8Array): (Body | undefined)[] {
  let at = 8;
  const number = (): number => {
    let value = 0;
    for (let shift = 0; ; shift += 7) {
      const byte = module[at++] ?? 0;
      value += (byte & 127) * 2 ** shift;
      if (byte < 128) return value;
    }
  };
  const text = (): string => {
    const length = number();
    at += length;
    return new TextDecoder().decode(module.subarray(at - length, at));
  };
  const bodies: Omit<Body, "name">[] = [];
  const names: string[] = [];
  while (at < module.length) {
    const id = module[at++];
    const length = number();
    const end = at + length;
    if (id === 10)
      for (let left = number(); left > 0; left--) {
        const start = at;
        const size = number();
        at += size;
        bodies.push({ start, end: at });
      }
    else if (id === 0 && text() === "name")
      while (at < end) {
        const part = module[at++];
        const size = number();
        const over = at + size;
        if (part === 1) for (let left = number(); left > 0; left--) names[number()] = text();
        at = over;
      }
    at = end;
  }
  const imported = Math.max(0, names.length - bodies.length);
  return Array.from(names, (name = "", index) => {
    const body = bodies[index - imported];
    return body && { name, ...body };
  });
}

/** The last index whose number is not over `value`, in a sorted list; -1 for none. */
function last(length: number, item: (index: number) => number, value: number): number {
  let low = 0;
  let high = length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (item(middle) <= value) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

export interface SourceMap {
  sources: string[];
  mappings: string;
}

/**
 * A call in WebAssembly, as Chromium (`at M.main (wasm://…:wasm-function[7]:0x1f)`), Firefox
 * (`@…:wasm-function[7]:0x1f`) and Safari (`main@M:wasm-function[7]`) write it.
 */
const CALL = /wasm-function\[(\d+)\](?::0x([0-9a-f]+))?\)?$/;
/** As Safari wrote it before: `<?>.wasm-function[main]@[wasm code]`. */
const NAMED = /wasm-function\[(.*)\]@\[wasm code\]$/;
/** Where Firefox goes on with what set a callback, as Dart does not: `setTimeout handler*f@…`. */
const CAUSE = /^[\w ]+\*/;

/** Functions the compiler adds around the program's own. */
const ADDED = /trampoline|dispatcher|forwarder|wrapper|^_?invokeMain|^\$/i;

/**
 * What the compiler adds to the name of a function that holds the code of another, which starts it
 * and is the next call: of an `async` one, of a constructor.
 */
const INNER =
  / (?:inner|\((?:body|checked entry|unchecked entry|constructor body|initializer)\)|field initializer|implicit [gs]etter)$/;

/** A function's name as Dart writes it. */
const written = (name: string): string =>
  name
    .replace(/ closure (\S+) at .*$/, ".$1")
    .replace(/ closure at .*$/, ".<anonymous closure>")
    .replace(INNER, "")
    // A method of an extension is `Extension|method`, and one without a name is `_extension#0`.
    .replace(/^([\w$#]+)\|(?:get#|set#)?/, "$1.")
    // A method of a mixin is in each class that is made with it.
    .replace(/^_Mixin\w*(?:&[\w$]+)*&([\w$]+)(?=\.)/, "$1");

/**
 * What reads the calls of a program out of a browser's stack, the innermost first. Those of Dart's
 * own libraries are left out: `own` says which files are the program's.
 */
export function reader(
  module: Uint8Array,
  map: () => SourceMap,
  own: (uri: string) => boolean,
): (stack: string) => Call[] {
  const read = () => {
    const { sources, mappings } = map();
    return {
      bodies: functions(module),
      places: places(mappings),
      sources: sources.map((uri) => (own(uri) ? uri : undefined)),
    };
  };
  let known: ReturnType<typeof read> | undefined;

  /**
   * The program's own place at a byte. Dart's small functions are copied into their callers: the
   * byte is then Dart's, and the place that led there is the last one before it in the function.
   */
  const placed = (byte: number, start: number): Omit<Call, "name"> | undefined => {
    const { places, sources } = known as NonNullable<typeof known>;
    for (let i = last(places.length, (i) => places[i]?.[0] ?? 0, byte); i >= 0; i--) {
      const [at, source, line, column] = places[i] as Place;
      if (at < start) break;
      const uri = sources[source];
      if (uri !== undefined) return { uri, line: line + 1, column: column + 1 };
    }
    return undefined;
  };

  return (stack) => {
    known ??= read();
    const { bodies } = known;
    const calls: Call[] = [];
    /** The function whose code was the last call, for its start is the next one. */
    let started = "";
    for (const line of stack.split("\n")) {
      if (CAUSE.test(line)) break;
      const [, index, hex] = CALL.exec(line) ?? [];
      const given = NAMED.exec(line)?.[1];
      const body = index
        ? bodies[Number(index)]
        : given && bodies.find((body) => body?.name === given);
      if (!body || ADDED.test(body.name)) continue;
      const { name, start, end } = body;
      const again = started === name;
      started = INNER.test(name) ? name.replace(INNER, "") : "";
      if (again) continue;
      const found = placed(hex ? Number.parseInt(hex, 16) : end - 1, start);
      if (found) calls.push({ name: written(name), ...(hex ? found : { uri: found.uri }) });
    }
    return calls;
  };
}
