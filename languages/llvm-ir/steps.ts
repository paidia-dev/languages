/**
 * The steps of LLVM's interpreter as a trace: after each instruction the values of its function, those of the
 * functions that wait for it, and what the program's variables hold in memory. The interpreter says of a step only
 * what came of it (./reader.ts). The rest is read from the instruction: which value it names, and what a `store` put
 * where.
 */
import type { Item, StateCell } from "@paidia/protocol";
import { STATE_KIND } from "@paidia/protocol";
import { type TraceStep, traceItem } from "@paidia/worker";
import type { Interpreted } from "./reader.ts";
import { definitions, type Source } from "./text.ts";

/** A value, as the interpreter writes it, and the step that made it. */
interface Known {
  text: string;
  step: number;
  /** What was there before. */
  was: string | null;
}
type Values = Map<string, Known>;

/** A call that has not returned. */
interface Call {
  of: string;
  values: Values;
  /** The variables that end with it. */
  owns: number[];
}

/** As many values, and as many places in memory: a step repeats them all. A title of so many characters. */
const [MAX_CELLS, MAX_TITLE] = [64, 200];

/** What a pointer leads to: `ptr 0x48 [new + 8]` is 8 bytes into what lies at 0x40. */
interface Pointer {
  address: number;
  base: number;
  /** What the interpreter calls that. */
  label: string;
  /** As a cell of the memory is called: `0x48 new+8`. */
  name: string;
}

const NAME = String.raw`(?:"[^"]*"|[-\w$.]+)`;
const RESULT = new RegExp(String.raw`^(%${NAME})\s*=`);
const STORE = new RegExp(
  String.raw`^store\s+(?:atomic\s+)?(?:volatile\s+)?(.*?),\s*ptr(?:\s+addrspace\(\d+\))?\s+([%@]${NAME})`,
);
const LOAD = new RegExp(String.raw`=\s*load\s.*,\s*ptr(?:\s+addrspace\(\d+\))?\s+([%@]${NAME})`);
const CALLS = /^calls @(.*?)\((.*)\)$/;
const POINTER = /^ptr 0x([\da-f]+) \[(.*?)(?: \+ (\d+))?\]$/i;
/** What writes to memory without a `store`: what it wrote is not known. */
const WRITES = /@(?:llvm\.)?(?:mem(?:cpy|move|set)|strcpy)\b/;

/** The parts of a list, not those of a list in it. */
function parts(list: string): string[] {
  const found = [""];
  let depth = 0;
  for (const sign of list) {
    if ("{[<(".includes(sign)) depth++;
    if ("}]>)".includes(sign)) depth--;
    if (sign === "," && depth === 0) found.push("");
    else found[found.length - 1] += sign;
  }
  return found.map((part) => part.trim()).filter((part) => part !== "");
}

const pointer = (text: string): Pointer | undefined => {
  const [, at, label = "", offset = "0"] = POINTER.exec(text) ?? [];
  if (at === undefined || label === "nullary") return undefined;
  const address = Number.parseInt(at, 16);
  const name = `0x${at} ${label}${offset === "0" ? "" : `+${offset}`}`;
  return { address, base: address - Number(offset), label, name };
};

/** The number that LLVM writes as the bits of a `double`, a `float` too, where six digits do not say it. */
function decoded(bits: string, type: string): number {
  const exact = new Float64Array(BigUint64Array.of(BigInt(bits)).buffer)[0] as number;
  if (type !== "float") return exact;
  for (let digits = 7; digits < 9; digits++) {
    const short = Number(exact.toPrecision(digits));
    if (Math.fround(short) === exact) return short;
  }
  return Number(exact.toPrecision(9));
}

/** A value without its type, which its instruction says, and a number as one writes it. */
function plain(text: string): string {
  if (text === "T") return "true";
  if (text === "F") return "false";
  if (/^ptr /.test(text))
    return text.startsWith("ptr 0x0 ") ? "null" : (text.split(" ")[1] ?? text);
  const [, type = "", value = text] =
    /^(i\d+|half|bfloat|float|double|x86_fp80|fp128) (\S+)$/.exec(text) ?? [];
  if (/^[-+]?Inf$/.test(value)) return value.replace("+", "").toLowerCase();
  if (/^-?\d+(?:\.\d*)?e[-+]\d+$/i.test(value)) return String(Number(value));
  if (/^(?:float|double)$/.test(type) && /^0x[\dA-F]{16}$/i.test(value))
    return String(decoded(value, type));
  return value;
}

/** The numbers of a vector, or of an array or a struct whose parts are alike. */
function lanes(text: string): string[] | undefined {
  const inside = /^[{<[]\s*(.*?)\s*[}>\]]$/.exec(text)?.[1];
  const values = (inside === undefined ? [] : parts(inside)).map(plain);
  return values.length > 1 && values.every((value) => /^[^\s{}<>[\]]+$/.test(value))
    ? values
    : undefined;
}
/** A value as a cell shows it. */
const said = (text: string) => lanes(text)?.join(" ") ?? plain(text);

export function stepsOf(source: Source, { first = [], steps = 0, hidden = 0 }: Interpreted): Item {
  const names = definitions(source.text);
  const functions = new Map(
    names
      .filter(({ kind, text }) => kind === "function" && text.startsWith("define"))
      .map(({ name, range }) => [name.slice(1).replace(/^"(.*)"$/, "$1"), range.start.line]),
  );
  /** The parameters of a function; one without a name has its number. */
  const parameters = (of: string, count: number) => {
    const line = functions.get(of);
    const own = names.filter(({ kind, within }) => kind === "argument" && within?.[0] === line);
    return Array.from({ length: count }, (_, i) => own[i]?.name ?? `%${i}`);
  };

  const calls: Call[] = [];
  const memory = new Map<number, Known & Pointer>();
  /** A global that no value has pointed at yet has no address here. */
  const globals = new Map<string, number>();
  const set = (values: Values, name: string, text: string, step: number) =>
    values.set(name, { text, step, was: values.get(name)?.text ?? null });
  /** Where an operand leads. A global's own name says no address, so it gets one of its own, below zero. */
  const place = (operand: string, values: Values): Pointer | undefined => {
    if (!operand.startsWith("@")) return pointer(values.get(operand)?.text ?? "");
    const address = globals.get(operand) ?? -1 - globals.size;
    globals.set(operand, address);
    return { address, base: address, label: operand, name: operand };
  };
  const write = (to: Pointer, text: string, step: number) =>
    memory.set(to.address, { ...to, text, step, was: memory.get(to.address)?.text ?? null });
  const forget = (gone: number) => {
    for (const [address, { base }] of memory) if (base === gone) memory.delete(address);
  };

  const shown = first.map(([, line, of, result], step): TraceStep => {
    const code = source.code(line);
    // A call that ended without a `ret`, or began without a word: the interpreter's word counts.
    while (calls.length > 1 && calls.at(-1)?.of !== of) calls.pop();
    if (calls.at(-1)?.of !== of) calls.push({ of, values: new Map(), owns: [] });
    const now = calls.at(-1) as Call;
    const name = RESULT.exec(code)?.[1];
    const [, called, given = ""] = CALLS.exec(result) ?? [];
    const [, stored, target] = STORE.exec(code) ?? [];
    const loaded = LOAD.exec(code)?.[1];
    if (called !== undefined) {
      if (functions.has(called)) {
        const values: Values = new Map();
        const all = parts(given);
        for (const [i, parameter] of parameters(called, all.length).entries())
          set(values, parameter, all[i] ?? "", step);
        calls.push({ of: called, values, owns: [] });
      }
    } else if (stored !== undefined && target !== undefined) {
      const operand = new RegExp(`[%@]${NAME}$`).exec(stored)?.[0];
      const constant = /(?:[<{[].*|\S+)$/.exec(
        stored.replace(/^(?:<[^>]*>|\{[^}]*\}|\[[^\]]*\]|\S+)\s+/, ""),
      )?.[0];
      const to = place(target, now.values);
      if (to)
        write(
          to,
          (operand && now.values.get(operand)?.text) ?? operand ?? constant ?? stored,
          step,
        );
    } else if (name !== undefined && result !== "") {
      set(now.values, name, result, step);
      const to = loaded === undefined ? undefined : place(loaded, now.values);
      const there = to && memory.get(to.address);
      if (to && (!there || said(there.text) !== said(result))) write(to, result, step);
      const own = /=\s*alloca\b/.test(code) ? pointer(result) : undefined;
      if (own) {
        now.owns.push(own.base);
        write(own, "undef", step);
      }
    }
    // What a function of the library wrote or gave back: the next `load` says what is there.
    if (WRITES.test(code) || /@free\b/.test(code)) {
      const operand = new RegExp(String.raw`\(\s*ptr\b[^,%@]*(%${NAME})`).exec(code)?.[1];
      const to = operand === undefined ? undefined : place(operand, now.values);
      if (to) forget(to.base);
    }
    if (/^ret\b/.test(code) && calls.length > 1) {
      for (const base of now.owns) forget(base);
      calls.pop();
    }

    const known = new Map([...memory.values()].map((one) => [one.address, one.name]));
    // Of several blocks with one name, as `malloc` in a loop makes them, only the address says which.
    const bases = new Map<string, Set<number>>();
    for (const { text } of [
      ...calls.flatMap(({ values }) => [...values.values()]),
      ...memory.values(),
    ]) {
      const to = pointer(text);
      if (to) bases.set(to.label, (bases.get(to.label) ?? new Set()).add(to.base));
    }
    const cell = (name: string, { text, step: since, was }: Known): StateCell => {
      const [to, many] = [pointer(text), lanes(text)];
      const target = to && known.get(to.address);
      return {
        name,
        value: said(text),
        ...(since === step ? { was: was === null ? null : said(was) } : {}),
        ...(to && bases.get(to.label)?.size === 1
          ? { note: to.name.slice(to.name.indexOf(" ") + 1) }
          : {}),
        ...(target === undefined ? {} : { to: { name: target } }),
        ...(many ? { count: many.length } : {}),
      };
    };
    const values = [...calls].reverse().flatMap(({ of, values }) =>
      [...values].map(([name, value], i) => ({
        ...cell(name, value),
        ...(i === 0 && calls.length > 1 ? { section: `@${of}` } : {}),
      })),
    );
    const places = [...memory.values()].map((one) => ({
      ...cell(one.name, one),
      ...(one.text === "undef" ? { unused: true as const } : {}),
    }));
    const groups = [
      { title: "Values", cells: values.slice(0, MAX_CELLS) },
      { title: "Memory", cells: places.slice(-MAX_CELLS) },
    ].filter(({ cells }) => cells.length > 0);
    const on = /^to (.*)$/.exec(result)?.[1];
    return {
      title: source.hidden(line) ? "hidden" : code.slice(0, MAX_TITLE),
      ...(source.hidden(line) ? {} : { range: source.whole(line) }),
      items: [
        ...(groups.length > 0 ? [{ kind: STATE_KIND, data: { groups } }] : []),
        ...(on ? [{ kind: "text/plain", data: `Goes on at ${on}.` }] : []),
      ],
    };
  });
  return traceItem(shown, steps - hidden > first.length);
}
