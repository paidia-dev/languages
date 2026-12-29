/** A message as the package reads it: its parts with their places, its mistakes, and what its variables hold. */
import { type Range, positionAt } from "@paidia/protocol";
import type { Diagnostic } from "@paidia/worker";
import { type Model, validate, visit } from "messageformat";
import { cstKey, messageFromCST, parseCST, type Tree } from "messageformat/cst";
import { FUNCTIONS, mistake } from "./words.ts";

/** Where a part of the message stands in the text. */
export interface Span {
  start: number;
  end: number;
}

export interface Reading {
  text: string;
  tree: Tree;
  faults: Diagnostic[];
  /** Without it, the message has a mistake. */
  message?: Model.Message;
  /** The variables that a program gives the message, each with what it holds as far as a function says it. */
  variables: Map<string, "number" | "date" | "text" | undefined>;
  range(span: Span): Range;
}

/** A message without a mistake. */
export type Read = Reading & Required<Pick<Reading, "message">>;
export const isRead = (reading: Reading): reading is Read => reading.message !== undefined;

export const spanOf = (node: { [cstKey]?: Span }): Span | undefined => node[cstKey];

/** The variable of the program that a variable of the message comes from: `$rest` of `.local $rest = {$count :offset subtract=1}`. */
export function origin(message: Model.Message, name: string): string | undefined {
  // A declaration names only what stands above it, so this ends.
  const local = message.declarations.findLast((d) => d.type === "local" && d.name === name);
  if (!local) return name;
  const { arg } = local.value;
  return arg?.type === "variable" ? origin(message, arg.name) : undefined;
}

function read(text: string): Reading {
  const tree = parseCST(text);
  const written = text.trimEnd();
  // A mistake at the end is shown at the last character, which can be two units long.
  const last = Math.max(written.length - (/[\ud800-\udbff].$/s.test(written) ? 2 : 1), 0);
  const range = ({ start, end }: Span): Range => {
    const from = Math.min(start, last);
    const next = from + ((text.codePointAt(from) ?? 0) > 0xffff ? 2 : 1);
    return {
      start: positionAt(text, from),
      end: positionAt(text, Math.max(Math.min(end, written.length), next)),
    };
  };
  const faults = new Map<number, Diagnostic>();
  /** One mistake can have several errors at one place: the first says it, and any says more than a space does. */
  const fault = (type: string, span: Span | undefined, message = "") => {
    const { start, end } = span ?? { start: 0, end: 1 };
    const before = faults.get(start);
    const said = mistake(type, message, text.slice(start));
    if (before && !before.message.startsWith("A space")) return;
    faults.set(start, { severity: 1, message: said, range: range({ start, end }) });
  };
  const variables: Reading["variables"] = new Map();
  const reading = (message?: Model.Message): Reading => ({
    ...{ text, tree, variables, range },
    faults: [...faults].toSorted(([a], [b]) => a - b).map(([, found]) => found),
    ...(message ? { message } : {}),
  });

  for (const error of tree.errors) fault(error.type, error, error.message);
  if (faults.size > 0) return reading();
  let message: Model.Message;
  try {
    message = messageFromCST(tree);
  } catch (error) {
    // Two options of one name are found only here.
    const { type, start, end } = error as { type: string } & Span;
    fault(type, { start, end }, (error as Error).message);
    return reading();
  }
  validate(message, (type, node) => fault(type, spanOf(node)));
  visit(message, {
    functionRef: (ref) => {
      if (Object.hasOwn(FUNCTIONS, ref.name)) return;
      const names = Object.keys(FUNCTIONS).join(", ");
      const span = spanOf(ref) ?? { start: 0, end: 1 };
      faults.set(span.start, {
        severity: 1,
        message: `\`:${ref.name}\` is no function of the standard, and no program is here to bring it. There are ${names}.`,
        range: range(span),
      });
    },
    value: (value) => {
      const name = value.type === "variable" ? origin(message, value.name) : undefined;
      if (name && !variables.has(name)) variables.set(name, undefined);
    },
  });
  visit(message, {
    expression: ({ arg, functionRef }) => {
      const name = arg?.type === "variable" ? origin(message, arg.name) : undefined;
      const kind = functionRef && FUNCTIONS[functionRef.name]?.kind;
      if (name && kind) variables.set(name, variables.get(name) ?? kind);
    },
  });
  return faults.size > 0 ? reading() : reading(message);
}

let newest: Reading | undefined;
/** What a text holds. The editor and the outputs ask for one text many times. */
export function readingOf(text: string): Reading {
  if (newest?.text !== text) newest = read(text);
  return newest;
}
