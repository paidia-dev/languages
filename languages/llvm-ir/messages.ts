/**
 * What is wrong or doubtful in a text, in words for the reader: LLVM's own, from its reader, its
 * verifier and its lint, with a sentence where they need one; and what this package knows besides:
 * pointer types of old, and what a text for another machine means here.
 */
import type { Position, Range } from "@paidia/protocol";
import type { Checked, Problem } from "./reader.ts";
import { definitions, mask, type OldPointer, oldPointers, type Source } from "./text.ts";

/** LSP's: an error stops a run, a warning and a note do not. */
export type Severity = 1 | 2 | 3;

export interface Finding {
  severity: Severity;
  message: string;
  /** Its line in the whole text, and its place in the document if it has one there. */
  line: number;
  range?: Range;
  /** The text is right, but no program is made of it here. */
  noProgram?: true;
  /** A pointer type as it was written of old: all of them can be changed at once. */
  pointer?: true;
  fix?: { title: string; range: Range; newText: string };
}

/** What helps with a message of the reader's, which knows only what it expected. */
const SYNTAX: [RegExp, string][] = [
  [
    /^expected comma after load's type/,
    "`load` names the type it reads, then the pointer: `load i32, ptr %p`.",
  ],
  [
    /^expected comma after getelementptr's type/,
    "`getelementptr` names the type it counts in, then the pointer: `getelementptr i32, ptr %p, i64 1`.",
  ],
  [
    /expected to be numbered/,
    "What has no name is numbered in the order of the text: parameters, blocks and results together.",
  ],
  [
    /^ptr\* is invalid/,
    "A `ptr` says nothing of what it points to, so a pointer to one is a `ptr` too.",
  ],
];
/** The same for the verifier's. */
const VERIFIER: [RegExp, string][] = [
  [
    /^Instruction does not dominate all uses/,
    "A value can be used only where its definition has run on every way there. A `phi` brings values from different ways together.",
  ],
  [
    /^PHINode should have one entry for each predecessor/,
    "The `phi` needs one pair for each block that branches here, and no other.",
  ],
  [/^PHI nodes not grouped at top of basic block/, "The `phi` instructions come first in a block."],
  [
    /^Entry block to function must not have predecessors/,
    "No branch leads to a function's first block.",
  ],
];

const WEBASSEMBLY = /^wasm(?:32|64)\b/;

/** The start of the first line that has what `pattern` finds; the document's first if none has. */
function placeOf(source: Source, pattern: RegExp): Position {
  for (const [line, text] of source.lines.entries()) {
    const found = pattern.exec(text);
    if (found) return { line, character: found.index + (/^\s*/.exec(found[0])?.[0].length ?? 0) };
  }
  return { line: 0, character: 0 };
}

function pointer(source: Source, { range, old, now, call }: OldPointer): Finding {
  return {
    severity: call ? 1 : 2,
    line: range.start.line + source.before,
    range,
    pointer: true,
    message: call
      ? `Write the function's type without a star: \`${now}\`. With it, LLVM takes this for a function that returns \`ptr\`.`
      : `\`${old}\` is the old way to write a pointer type. Write \`${now}\`.`,
    fix: { title: `Write \`${now}\``, range, newText: now },
  };
}

/** A string whose type has another length than its text, which is easily miscounted. */
function length(source: Source, { line, character }: Position, said: string) {
  const [, is, expected = ""] =
    /got type '(\[\d+ x i8\])' but expected '(\[\d+ x i8\])'/.exec(said) ?? [];
  const at = is ? source.line(line).lastIndexOf(expected, character) : -1;
  if (!is || at < 0) return undefined;
  const [bytes] = /\d+/.exec(is) ?? [];
  const range = { start: { line, character: at }, end: { line, character: at + expected.length } };
  return {
    message: `The text has ${bytes} bytes, each \`\\00\` one of them: its type is \`${is}\`.`,
    fix: { title: `Write \`${is}\``, range, newText: is },
  };
}

/** A finding for each problem LLVM reports; undefined for one that says nothing here. */
function finding(source: Source, problem: Problem, checked: Checked): Finding | undefined {
  const [line] = problem.range;
  const range = source.range(problem.range);
  const found = (severity: Severity, message: string, at = range): Finding => ({
    severity,
    message,
    line,
    ...(at ? { range: at } : {}),
  });
  const onLayout = (severity: Severity, message: string): Finding => {
    const start = placeOf(source, /^\s*target\s+(?:datalayout|triple)\b/);
    return { severity, message, line: start.line + source.before, range: source.whole(start.line) };
  };
  const [first = "", ...details] = problem.message.split("\n");
  const help = (table: [RegExp, string][]) => table.find(([words]) => words.test(first))?.[1];
  switch (problem.kind) {
    case "syntax": {
      const counted = range && length(source, range.start, first);
      if (counted) return { ...found(1, `${first}\n${counted.message}`), fix: counted.fix };
      const word = range && source.line(range.start.line).slice(range.start.character);
      const unended =
        /^expected instruction opcode/.test(first) &&
        /^(?:\}|(?:"[^"]*"|[-\w$.]+):)/.test(word ?? "");
      const more = unended
        ? "The block before this has no end: its last instruction is a `br`, a `ret` or another that says where to go on."
        : help(SYNTAX);
      return found(1, more ? `${first}\n${more}` : first);
    }
    case "verifier": {
      // Of the values it names, the place is the last instruction's: there, the one it is about.
      const name = /^([%@](?:"[^"]*"|[-\w$.]+)) = /.exec(details[0] ?? "")?.[1];
      const text = range && source.line(range.start.line);
      const at =
        name && details.length > 1 && text ? text.indexOf(name, range.start.character) : -1;
      const start = range && at >= 0 ? { line: range.start.line, character: at } : undefined;
      const shown = source.hidden(line) ? [] : details;
      const words = [first, ...shown.map((d) => `  ${d}`), help(VERIFIER) ?? ""].filter(Boolean);
      return found(1, words.join("\n"), start ? source.word(start) : range);
    }
    case "lint":
      return found(/^Undefined /.test(first) ? 2 : 3, first);
    case "stopped":
      return found(1, first);
    case "more": {
      // After the last error that has a place.
      const last = checked.problems.at(-2)?.range ?? problem.range;
      return {
        severity: 2,
        message: `There are more errors than these ${first}: LLVM's reader looked no further.`,
        line: last[0],
        ...(source.range(last) ? { range: source.range(last) as Range } : {}),
      };
    }
    case "asm":
    case "module asm": {
      if (WEBASSEMBLY.test(checked.triple ?? "")) return undefined;
      const start = placeOf(source, /^\s*module asm\b/);
      return {
        ...found(
          2,
          "Assembly is for the processor of the module's target. A program runs here as WebAssembly, and only its assembly is understood.",
        ),
        ...(problem.kind === "asm"
          ? {}
          : { line: start.line + source.before, range: source.word(start) }),
      };
    }
    case "intrinsic":
      return {
        ...found(
          2,
          `\`${first}\` stands for an instruction of another processor: a program that calls it does not run here.`,
        ),
        noProgram: true,
      };
    case "type":
      return {
        ...found(
          2,
          `Only some processors have values of the type \`${first}\`, and WebAssembly is none of them: a program that uses it does not run here.`,
        ),
        noProgram: true,
      };
    case "pointers":
      return {
        ...onLayout(
          2,
          `A pointer has ${first} bits in this data layout. A program runs here only with pointers of 32 or 64 bits.`,
        ),
        noProgram: true,
      };
    case "layout":
      return {
        ...onLayout(
          2,
          `This machine has the parts of \`${first}\` at other places in memory than WebAssembly, and the text may have such places as numbers: a program made of it would read the wrong ones, and does not run here.`,
        ),
        noProgram: true,
      };
    case "bytes":
      return onLayout(
        2,
        "This data layout puts the highest byte of a number first. A program runs here with the lowest byte first: what reads a number byte by byte gets them in the other order.",
      );
    case "other":
      return {
        ...found(
          2,
          `\`@${first}\` shares structures or numbers with the program, and the text's system has them in another form than the C library here: a program that calls it does not run here.`,
        ),
        noProgram: true,
      };
    case "rounding":
      return {
        ...found(
          2,
          `\`@${first}\` is for rounding modes or for the flags of floating-point exceptions, and WebAssembly has neither: a program that calls it does not run here.`,
        ),
        noProgram: true,
      };
    case "varargs":
      return {
        ...found(
          2,
          "This reads the values of `...` as the text's machine keeps them (C's `va_list`), and WebAssembly keeps them in another way: a program made of it would read wrong values, and does not run here. Compile the C with `--target=wasm32-wasip1`, or take the LLVM IR that a C playground shows. LLVM's own `va_arg` suits every machine.",
        ),
        noProgram: true,
      };
  }
}

/** All there is to say of a text, in its order. */
export function findings(source: Source, checked: Checked): Finding[] {
  const all = checked.problems
    .map((problem) => finding(source, problem, checked))
    .filter((f) => f !== undefined);
  const document = source.lines.join("\n");
  all.push(...oldPointers(document).map((p) => pointer(source, p)));
  const { triple } = checked;
  if (triple && !WEBASSEMBLY.test(triple)) {
    const start = placeOf(source, /^\s*target\s+triple\b/);
    const [processor] = triple.split("-");
    all.push({
      severity: 3,
      line: start.line + source.before,
      range: { start, end: { ...start, character: source.line(start.line).length } },
      message: `A program runs here as WebAssembly, not on ${processor}, with its variables laid out in memory as this text says. LLVM's passes know no costs of ${processor} here, so they may choose otherwise than LLVM does there.`,
    });
  }
  return all.sort((a, b) => a.line - b.line || a.severity - b.severity);
}

/** The functions LLVM's passes leave alone, by their attribute. */
export function untouched(source: Source): string | undefined {
  const text = source.lines.join("\n");
  const code = mask(text).split("\n");
  const groups = new Set(
    code.flatMap((line) => {
      const [, group, words = ""] = /^\s*attributes\s+(#\d+)\s*=\s*\{(.*)/.exec(line) ?? [];
      return group && /\boptnone\b/.test(words) ? [group] : [];
    }),
  );
  const names = definitions(text)
    .filter(({ kind, range }) => {
      const line = code[range.start.line] ?? "";
      if (kind !== "function" || !/^\s*define\b/.test(line)) return false;
      return (
        /\boptnone\b/.test(line) || [...line.matchAll(/#\d+/g)].some(([group]) => groups.has(group))
      );
    })
    .map(({ name }) => name);
  if (names.length === 0) return undefined;
  const one = names.length === 1;
  return `${names.slice(0, 5).join(", ")}${names.length > 5 ? " and others" : ""} ${one ? "has" : "have"} the attribute \`optnone\`, which tells LLVM's passes to leave ${one ? "it" : "them"} alone. clang writes it without an optimization level; take it out to see what the passes do.`;
}
