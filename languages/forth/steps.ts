/**
 * What the stacks hold, as cells, and the steps of a program (../trace.ts), word by word, with the stacks and the
 * program's variables after each. Gforth says where it reads and what it runs (engine.ts, `Moment`), so a word has
 * the text up to where Gforth begins to read the next one: `VARIABLE X`, `." Hello"`.
 */
import type { Item, StateCell, StateGroup } from "@paidia/protocol";
import { stateChanges, type TextDocument } from "@paidia/worker";
import { ownLines, type Place, Recorder } from "../trace.ts";
import type { Moment } from "./engine.ts";

const words = (text: string) => new Set(text.split(" "));

/** The words that change no stack: comments, and what orders a definition. */
const QUIET = words(
  "( \\ [ : ; :NONAME [: ;] IMMEDIATE THEN ENDIF ELSE BEGIN AGAIN REPEAT LOOP NEXT CASE ENDOF EXIT",
);
/** Between these and what closes them, in a definition, Gforth has items of its own on the stack. */
const OPENING = words("[ {: {");
/** The words of Gforth that make a variable. The program's own may make one with `CREATE`. */
const MAKING = words("VARIABLE FVARIABLE 2VARIABLE VALUE FVALUE 2VALUE CREATE");

/** The places that are shown of a stack after a step, and the numbers of one variable. */
const MAX_SHOWN = 16;

interface Variable {
  name: string;
  /** Where its data begins and ends. */
  from: number;
  to: number;
  isReal: boolean;
}

/** A word where Gforth reads it. */
interface Word extends Place {
  line: number;
  from: number;
  isCompiled: boolean;
}

/** The groups of the two stacks, whose tops are the last. Shown is the top first. */
const STACK = "Stack";
const FLOATS = "Floats";
const stackGroup = (title: string, cells: StateCell[]): StateGroup => ({
  title,
  layout: "stack",
  cells: cells.reverse(),
});
const floatCell = (value: number): StateCell => ({ value: String(value) });

/** A stack with as many places as fit; other groups as they are. */
function cut(group: StateGroup, most: number): StateGroup {
  if (group.layout !== "stack") return group;
  const cells = group.cells.slice(0, most);
  const rest = group.cells.length - cells.length;
  if (rest > 0) cells.push({ value: "…", note: `${rest} more` });
  return { ...group, cells: cells.length > 0 ? cells : [{ value: "empty", unused: true }] };
}

/** What a program left on the stacks: a number also in hexadecimal, where its digits do not show that. */
export function left(
  stack: readonly number[],
  floats: readonly number[],
  most: number,
): StateGroup[] {
  const cell = (value: number): StateCell => ({
    value: String(value),
    ...(Math.abs(value) > 255 ? { note: `$${(value >>> 0).toString(16).toUpperCase()}` } : {}),
  });
  return [stackGroup(STACK, stack.map(cell)), stackGroup(FLOATS, floats.map(floatCell))]
    .filter(({ cells }) => cells.length > 0)
    .map((group) => cut(group, most));
}

export class Steps {
  readonly #recorder = new Recorder();
  readonly #lines: string[];
  readonly #isOwn: (line: number) => boolean;
  /** The words of the definitions, by where they stand. */
  readonly #compiled = new Map<string, Word>();
  /** The word that was read last. */
  #word: Word | undefined;
  /** The words that the program defines. */
  readonly #own = new Set<string>();
  readonly #variables: Variable[] = [];
  /** Where the data of the newest word begins. */
  #newest = 0;
  #hasFloats = false;
  /** The state after the last step. */
  #before: StateGroup[] = [];
  /** The stacks of all steps, which get the room that each has at its deepest. */
  readonly #stacks: StateGroup[] = [];

  constructor(document: TextDocument) {
    this.#lines = document.text.split("\n");
    this.#isOwn = ownLines(document);
  }

  get isFull(): boolean {
    return this.#recorder.isFull;
  }

  print(stream: "stdout" | "stderr", text: string): void {
    this.#recorder.print(stream, text);
  }

  at(moment: Moment): void {
    const { kind, line, from } = moment;
    const key = `${line}:${from}`;
    const isOwn = this.#isOwn(line);
    if (kind === "run") {
      if (isOwn) this.#recorder.at(this.#compiled.get(key), this.#state(moment));
      return;
    }
    const isCompiled = kind === "compile";
    const last = this.#word;
    if (last) {
      if (!isCompiled && last.isCompiled && OPENING.has(last.title)) return;
      Object.assign(last, this.#place(last.line, last.from, line === last.line ? from : undefined));
      if (!last.isCompiled) this.#define(last.title, moment);
    }
    const word = this.#read(line, from, isCompiled);
    this.#word = word;
    if (!isCompiled) this.#recorder.at(isOwn ? word : undefined, this.#state(moment));
    else if (word) this.#compiled.set(key, word);
  }

  /** The output. `said` is what there is to say of the program's end; `isFailed`: an error ended it. */
  items(said: readonly Item[], isFailed: boolean, kinds: readonly string[]): Item[] {
    // Gforth could not compile this word.
    const refused = isFailed && this.#word?.isCompiled ? this.#word : undefined;
    if (!this.isFull && (refused || !isFailed))
      this.#recorder.at(refused, this.#shown(this.#before));
    for (const title of [STACK, FLOATS]) {
      const own = this.#stacks.filter((group) => group.title === title);
      const room = Math.max(...own.map(({ cells }) => cells.length));
      for (const group of own) group.room = room;
    }
    return this.#recorder.items(said, kinds);
  }

  /** The word at a place, or after the blanks there; none at the line's end. */
  #read(line: number, at: number, isCompiled: boolean): Word | undefined {
    const rest = (this.#lines[line] ?? "").slice(at);
    const from = at + rest.search(/\S|$/);
    const [text] = /\S+/.exec(rest) ?? [];
    return text
      ? { ...this.#place(line, from, from + text.length), line, from, isCompiled }
      : undefined;
  }

  #place(line: number, from: number, to?: number): Place {
    const title = (this.#lines[line] ?? "").slice(from, to).trimEnd();
    const character = from + title.length;
    return {
      title,
      range: { start: { line, character: from }, end: { line, character } },
      isQuiet: QUIET.has(/^\S+/.exec(title)?.[0].toUpperCase() ?? ""),
    };
  }

  /** Looks whether what was read and run made a variable, and how far the newest one's data goes. */
  #define(text: string, { body, here }: Moment): void {
    const [by = "", ...rest] = text.split(/\s+/);
    const [maker, name] = [by.toUpperCase(), rest.at(-1)];
    if (body !== this.#newest && name) {
      if (maker === ":") this.#own.add(name.toUpperCase());
      else if (MAKING.has(maker) || this.#own.has(maker))
        this.#variables.push({
          name,
          from: body,
          to: here,
          isReal: /^F(VARIABLE|VALUE)$/.test(maker),
        });
    }
    this.#newest = body;
    const last = this.#variables.at(-1);
    if (last?.from === body) last.to = here;
  }

  #state({ stack, floats, memory }: Moment): StateGroup[] {
    const groups: StateGroup[] = [
      stackGroup(
        STACK,
        stack.map((value) => this.#cell(value)),
      ),
    ];
    if (this.#variables.length > 0)
      groups.push({
        title: "Variables",
        cells: this.#variables.map((one) => variableCell(one, memory)),
      });
    this.#hasFloats ||= floats.length > 0;
    if (this.#hasFloats) groups.push(stackGroup(FLOATS, floats.map(floatCell)));
    const changed = stateChanges(groups, this.#before);
    this.#before = groups;
    return this.#shown(changed);
  }

  #shown(groups: readonly StateGroup[]): StateGroup[] {
    const shown = groups.map((group) => cut(group, MAX_SHOWN));
    this.#stacks.push(...shown.filter(({ layout }) => layout === "stack"));
    return shown;
  }

  /** A number on the stack. An address is called by the variable there. */
  #cell(number: number): StateCell {
    const place = this.#variables.find(({ from, to }) => number >= from && number < to);
    if (!place) return { value: String(number) };
    const { name, from } = place;
    // Beyond the numbers that are shown it is the place of `…`.
    const index = Math.min(Math.floor((number - from) / sizeOf(place)), MAX_SHOWN);
    return {
      value: number === from ? name : `${name}+${number - from}`,
      note: `address ${number}`,
      to: { name, index },
    };
  }
}

/** The bytes of one number of a variable: a float, a cell, or a byte if they make no whole cell. */
const sizeOf = ({ from, to, isReal }: Variable) => (isReal ? 8 : (to - from) % 4 === 0 ? 4 : 1);

/** What a variable holds. */
function variableCell(variable: Variable, memory: DataView): StateCell {
  const { name, from, to, isReal } = variable;
  const size = sizeOf(variable);
  const count = Math.floor((to - from) / size);
  const read = (_: unknown, i: number) => {
    const at = from + i * size;
    if (isReal) return memory.getFloat64(at, true);
    return size === 4 ? memory.getInt32(at, true) : memory.getUint8(at);
  };
  const value = Array.from({ length: Math.min(count, MAX_SHOWN) }, read).join(" ") || "empty";
  if (count > MAX_SHOWN)
    return { name, value: `${value} …`, note: `${count} numbers`, count: MAX_SHOWN + 1 };
  return { name, value, ...(count > 1 ? { count } : {}) };
}
