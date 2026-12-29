/**
 * The trace of a run as trees: what each scope gave, and why. Catala's runtime keeps the trace; each step
 * has its place, and the headings of the law that it stands under.
 */
import type { Range } from "@paidia/protocol";
import { MAIN } from "./engine.ts";

/** A node of a tree item. */
export interface Node {
  label: string;
  /** A class of the page's, for a site's own style. */
  kind?: string;
  range?: Range;
  children?: Node[];
}

type Value = string | boolean | Value[] | { [name: string]: Value };

/** Lines and columns count from 1. */
interface Place {
  file: string;
  start: { line: number; character: number };
  end: { line: number; character: number };
  /** The headings of the law above the place, the nearest first. */
  law_headings?: string[];
}

export interface Step {
  element: {
    kind: string;
    name?: string;
    /** Of a variable of a scope: whether it is a result. */
    output?: boolean;
    /** Of a definition that was tried: what it says the value is. */
    cons_pos?: Place;
    message?: string;
  };
  pos: Place;
  /** None where the run ended before there was one. */
  value?: Value;
  trace?: Step[];
}

/** The place in the document; none for one in Catala's own library. */
const rangeOf = ({ file, start, end }: Place): { range?: Range } =>
  file === MAIN
    ? {
        range: {
          start: { line: start.line - 1, character: start.character - 1 },
          end: { line: end.line - 1, character: end.character - 1 },
        },
      }
    : {};

const article = ({ law_headings: [nearest] = [] }: Place): string | undefined => nearest;

/** `2027-02-28`, `3 months`: Catala writes them between bars and brackets. */
const plain = (value: string) => value.replace(/^\|(.*)\|$|^\[(.*)\]$/, "$1$2");

/** A value under its name: of one with parts, each part is a node of its own. */
function named(name: string, value: Value | undefined): Node {
  if (value === undefined) return { label: name };
  if (typeof value !== "object") return { label: `${name} = ${plain(String(value))}` };
  if (Array.isArray(value)) {
    if (value.length === 0) return { label: `${name} = []` };
    return { label: name, children: value.map((part, i) => named(`${i + 1}`, part)) };
  }
  const parts = Object.entries(value);
  if (parts.length === 0) return { label: name };
  return { label: name, children: parts.map(([part, inner]) => named(part, inner)) };
}

const tried = (step: Step) => (step.trace ?? []).filter((s) => s.element.kind === "exception");
/** The scope whose results are all of a variable's value: `equals output of …`. */
const called = ({ value, trace = [] }: Step) =>
  trace.find(
    (s) => s.element.kind === "scope_call" && JSON.stringify(s.value) === JSON.stringify(value),
  );

/** The definition that gave a variable its value; none where two did, or nothing. */
function rule(step: Step): Place | undefined {
  const [first, ...others] = tried(step).filter((s) => s.value === true);
  return others.length === 0 ? first?.element.cons_pos : undefined;
}

/** What a scope gave: its results, each at the definition that it comes from. */
export function result(call: Step): Node {
  const variables = (call.trace ?? []).filter((s) => s.element.output);
  return {
    label: call.element.name ?? "",
    kind: "scope",
    ...rangeOf(call.pos),
    children: variables.map((step) => {
      const { name = "" } = step.element;
      const inner = called(step);
      const node = inner ? { ...result(inner), label: name } : named(name, step.value);
      return { ...node, ...rangeOf(rule(step) ?? step.pos) };
    }),
  };
}

/** Why a scope gave what it did: each value with the article that it comes from, and what was tried. */
export function why(step: Step): Node[] {
  const { element, pos, value } = step;
  // Not what a function of Catala's library does.
  const trace = (step.trace ?? []).filter((s) => s.pos.file === MAIN);
  const { kind, name = "" } = element;
  const inside = () => trace.flatMap(why);
  const node = (label: string, place = pos, children = inside()): Node[] => [
    { label, kind, ...rangeOf(place), ...(children.length > 0 ? { children } : {}) },
  ];
  switch (kind) {
    case "scope_call":
      return node(name);
    case "scope_var": {
      const call = called(step);
      if (call) return node(name, call.pos, (call.trace ?? []).flatMap(why));
      const source = rule(step);
      const { label, children = [] } = named(name, value);
      const from = source && article(source);
      // Where one definition alone was tried, the article beside the value says it all.
      const steps =
        tried(step).length > 1
          ? trace
          : trace.flatMap((s) => (s.element.kind === "exception" ? (s.trace ?? []) : [s]));
      return node(from ? `${label} · ${from}` : label, source, [
        ...children,
        ...steps.flatMap(why),
      ]);
    }
    case "exception": {
      const place = element.cons_pos ?? pos;
      const where = article(place) ?? "A definition";
      return value === true ? node(`${where}: applies`, place) : node(`${where}: does not apply`);
    }
    case "local_var":
    case "function_call": {
      const { label, children = [] } = named(name, value);
      return node(label, pos, [...children, ...inside()]);
    }
    case "assertion": {
      const fails = trace.some((s) => s.element.kind === "error");
      return node(fails ? "An assertion fails" : "An assertion holds", pos, []);
    }
    case "error":
      return node(element.message ?? "An error");
    default:
      return inside();
  }
}
