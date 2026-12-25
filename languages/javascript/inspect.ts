/**
 * How `console.log` prints its arguments: the format directives of Node.js's
 * `util.format` and a compact `util.inspect`, with the same look for the usual
 * values (objects, arrays, Maps, Sets, errors, classes) and none of its
 * options. An error prints with its class, its message, its own properties, its
 * cause and an AggregateError's errors, but with no stack: stacks differ between
 * engines, and the text is part of what an example expects. An error that ends
 * the program is told with its calls (./stack.ts).
 * Lines break where Node breaks them, but arrays of numbers are never
 * laid out in columns.
 */

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
/** The sum that Node.js holds a line to: the texts, two for each, and ten. */
const WIDTH = 80;
const MAX_ITEMS = 100;
const MAX_DEPTH = 2;

function quote(text: string): string {
  const mark = !text.includes("'")
    ? "'"
    : !text.includes('"')
      ? '"'
      : !text.includes("`")
        ? "`"
        : "'";
  const escaped = text
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/\t/g, "\\t")
    .replace(/\r/g, "\\r")
    .replace(/\p{Cc}/gu, (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, "0")}`);
  return mark === "'" ? `'${escaped.replace(/'/g, "\\'")}'` : `${mark}${escaped}${mark}`;
}

const keyOf = (key: string | symbol): string =>
  typeof key === "symbol" ? String(key) : IDENTIFIER.test(key) ? key : quote(key);

function constructorName(value: object): string | null {
  for (let o: object | null = value; o !== null; o = Object.getPrototypeOf(o) as object | null) {
    const descriptor = Object.getOwnPropertyDescriptor(o, "constructor");
    const ctor: unknown = descriptor?.value;
    if (typeof ctor === "function" && ctor.name !== "") return ctor.name;
  }
  return null;
}

function functionLabel(fn: (...args: unknown[]) => unknown): string {
  const source = Function.prototype.toString.call(fn);
  const kind = source.startsWith("class")
    ? "class"
    : /^async\s*function\s*\*/.test(source)
      ? "AsyncGeneratorFunction"
      : /^async/.test(source)
        ? "AsyncFunction"
        : /^function\s*\*/.test(source)
          ? "GeneratorFunction"
          : "Function";
  if (kind === "class") return `[class ${fn.name || "(anonymous)"}]`;
  return fn.name ? `[${kind}: ${fn.name}]` : `[${kind} (anonymous)]`;
}

function primitive(value: unknown): string | undefined {
  switch (typeof value) {
    case "string":
      return quote(value);
    case "number":
      return Object.is(value, -0) ? "-0" : String(value);
    case "bigint":
      return `${value}n`;
    case "boolean":
    case "undefined":
      return String(value);
    case "symbol":
      return value.toString();
    default:
      return value === null ? "null" : undefined;
  }
}

/** The calls that an error came through, a line each. */
export type Stack = (error: Error) => string[];

function join(open: string, close: string, parts: string[], prefix: string, indent: number) {
  const head = prefix === "" ? "" : `${prefix} `;
  if (parts.length === 0) return `${head}${open}${close}`;
  const length = parts.reduce((sum, part) => sum + part.length + 2, 10);
  if (
    length + indent + head.length + open.length <= WIDTH &&
    ![prefix, ...parts].some((p) => p.includes("\n"))
  )
    return `${head}${open} ${parts.join(", ")} ${close}`;
  const pad = " ".repeat(indent);
  return `${head}${open}\n${pad}  ${parts.join(`,\n${pad}  `)}\n${pad}${close}`;
}

function show(
  value: unknown,
  depth: number,
  seen: object[],
  indent: number,
  stack?: Stack,
): string {
  const flat = primitive(value);
  if (flat !== undefined) return flat;
  if (typeof value === "function") {
    const label = functionLabel(value as (...args: unknown[]) => unknown);
    return label;
  }
  const object = value as object;
  if (seen.includes(object)) return "[Circular]";
  if (object instanceof Error) return showError(object, depth, seen, indent, stack);
  if (object instanceof Date)
    return Number.isNaN(object.getTime()) ? "Invalid Date" : object.toISOString();
  if (object instanceof RegExp) return object.toString();
  if (object instanceof Promise) return "Promise { <pending> }";
  if (object instanceof WeakMap || object instanceof WeakSet)
    return `${object instanceof WeakMap ? "WeakMap" : "WeakSet"} { <items unknown> }`;

  const name = constructorName(object);
  const isArray = Array.isArray(object);
  const tag = Object.prototype.toString.call(object).slice(8, -1);
  const label = isArray
    ? ""
    : name === null
      ? `[${tag}: null prototype]`
      : name === "Object" && tag === "Object"
        ? ""
        : name === tag || tag === "Object"
          ? name
          : `${name} [${tag}]`;
  if (depth > MAX_DEPTH) return isArray ? "[Array]" : `[${name ?? "Object"}]`;

  const inner = [...seen, object];
  const child = (v: unknown) => show(v, depth + 1, inner, indent + 2, stack);
  const parts: string[] = [];
  let open = "{";
  let close = "}";
  let prefix = label;

  const limited = <T>(items: Iterable<T>, size: number, each: (item: T) => string) => {
    let n = 0;
    for (const item of items) {
      if (n++ >= MAX_ITEMS) break;
      parts.push(each(item));
    }
    if (size > MAX_ITEMS)
      parts.push(`... ${size - MAX_ITEMS} more item${size - MAX_ITEMS > 1 ? "s" : ""}`);
  };

  let skip = new Set<string | symbol>();
  if (isArray) {
    [open, close] = ["[", "]"];
    if (name !== "Array") prefix = `${name ?? "[Array: null prototype]"}(${object.length})`;
    let holes = 0;
    const flush = () => {
      if (holes > 0) parts.push(`<${holes} empty item${holes > 1 ? "s" : ""}>`);
      holes = 0;
    };
    for (let i = 0; i < Math.min(object.length, MAX_ITEMS); i++) {
      if (i in object) {
        flush();
        parts.push(child((object as unknown[])[i]));
      } else holes++;
    }
    flush();
    if (object.length > MAX_ITEMS)
      parts.push(
        `... ${object.length - MAX_ITEMS} more item${object.length - MAX_ITEMS > 1 ? "s" : ""}`,
      );
    skip = new Set(Object.keys(object).filter((k) => /^\d+$/.test(k)));
  } else if (ArrayBuffer.isView(object) && !(object instanceof DataView)) {
    [open, close] = ["[", "]"];
    const array = object as unknown as ArrayLike<unknown>;
    prefix = `${name}(${array.length})`;
    limited(
      Array.from({ length: Math.min(array.length, MAX_ITEMS) }, (_, i) => array[i]),
      array.length,
      child,
    );
    skip = new Set(Object.keys(object).filter((k) => /^\d+$/.test(k)));
  } else if (object instanceof Map) {
    prefix = `${name ?? "Map"}(${object.size})`;
    limited(object, object.size, ([k, v]) => `${child(k)} => ${child(v)}`);
  } else if (object instanceof Set) {
    prefix = `${name ?? "Set"}(${object.size})`;
    limited(object, object.size, child);
  } else if (object instanceof ArrayBuffer) {
    prefix = `ArrayBuffer`;
    parts.push(`byteLength: ${object.byteLength}`);
  }

  parts.push(...properties(object, skip, child));
  if (
    typeof (object as { [Symbol.toStringTag]?: unknown })[Symbol.toStringTag] === "string" &&
    prefix === "" &&
    name !== null &&
    name !== "Object"
  )
    prefix = name;
  return join(open, close, parts, prefix, indent);
}

/** The enumerable properties an object has itself, but for those in `skip`: `key: value`. */
function properties(
  object: object,
  skip: ReadonlySet<string | symbol>,
  child: (value: unknown) => string,
): string[] {
  return [...Object.keys(object), ...Object.getOwnPropertySymbols(object)].flatMap((key) => {
    if (skip.has(key) || !Object.prototype.propertyIsEnumerable.call(object, key)) return [];
    const { get, set, value } = Object.getOwnPropertyDescriptor(object, key) ?? {};
    const shown = get ? (set ? "[Getter/Setter]" : "[Getter]") : set ? "[Setter]" : child(value);
    return [`${keyOf(key)}: ${shown}`];
  });
}

/**
 * An error's class and message. A class whose errors have another's name has both, as in Node.js:
 * `class NotFound extends Error {}` gives `NotFound [Error]: gone`.
 */
export function errorText(error: Error): string {
  const name = String(error.name) || "Error";
  const own = constructorName(error) ?? name;
  const known = name.endsWith("Error") && own !== name;
  const title = known ? (own.includes(name) ? own : `${own} [${name}]`) : name;
  return error.message === "" ? title : `${title}: ${error.message}`;
}

/** What the text of an error says already. */
const SAID = new Set(["name", "message", "stack"]);

function showError(error: Error, depth: number, seen: object[], indent: number, stack?: Stack) {
  const text = errorText(error).replace(/\n/g, `\n${" ".repeat(indent)}`);
  const calls = stack?.(error) ?? [];
  const title =
    calls.length > 0
      ? [text, ...calls].join(`\n${" ".repeat(indent + 4)}`)
      : depth === 0
        ? text
        : `[${text}]`;
  // The causes of causes: beyond this depth each is its message alone.
  if (depth > MAX_DEPTH) return title;
  const child = (v: unknown) => show(v, depth + 1, [...seen, error], indent + 2, stack);
  const parts = properties(error, SAID, child);
  // Not enumerable where the constructor set them, which the brackets say.
  for (const key of ["cause", "errors"]) {
    const { value, enumerable = true } = Object.getOwnPropertyDescriptor(error, key) ?? {};
    if (!enumerable) parts.push(`[${key}]: ${child(value)}`);
  }
  return parts.length === 0 ? title : join("{", "}", parts, title, indent);
}

/** A value as `console.log` shows it inside a message, strings quoted; its errors with their `stack`. */
export function inspect(value: unknown, stack?: Stack): string {
  return show(value, 0, [], 0, stack);
}

/** A top-level argument of `console.log`: a string is printed as it is. */
const plain = (value: unknown): string => (typeof value === "string" ? value : inspect(value));

/** `util.format`: `%s %d %i %f %j %o %O %c` and `%%` in a leading string, then the rest. */
export function format(args: readonly unknown[]): string {
  const [first, ...rest] = args;
  if (typeof first !== "string" || !first.includes("%")) return args.map(plain).join(" ");
  let used = 0;
  const text = first.replace(/%([sdifjoOc%])/g, (match, code: string) => {
    if (code === "%") return "%";
    if (used >= rest.length) return match;
    const value = rest[used++];
    switch (code) {
      case "s":
        return typeof value === "string"
          ? value
          : typeof value === "object" && value !== null && !(value instanceof Error)
            ? inspect(value)
            : typeof value === "bigint"
              ? `${value}n`
              : typeof value === "symbol"
                ? value.toString()
                : value instanceof Error
                  ? errorText(value)
                  : String(value);
      case "d":
        return typeof value === "bigint"
          ? `${value}n`
          : typeof value === "object"
            ? "NaN"
            : String(Number(value));
      case "i":
        return typeof value === "bigint"
          ? `${value}n`
          : typeof value === "object"
            ? "NaN"
            : String(Number.parseInt(String(value), 10));
      case "f":
        return typeof value === "symbol" ? "NaN" : String(Number.parseFloat(String(value)));
      case "j":
        try {
          return JSON.stringify(value) ?? "undefined";
        } catch {
          return "[Circular]";
        }
      case "c":
        return "";
      default:
        return inspect(value);
    }
  });
  return [text, ...rest.slice(used).map(plain)].join(" ");
}
