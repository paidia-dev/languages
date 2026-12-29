/**
 * What Agda prints in `--interaction-json` mode, as the workers need it. Agda
 * reads one command per line and answers each with a batch of JSON values, one
 * per line, the first line of a batch after a `JSON> ` prompt. `parseResponse`
 * keeps the errors, warnings, goals and answers, and the highlighting where a
 * load asked for it (./highlighting.ts reads that); the rest is progress.
 *
 * Agda's positions are 1-based lines and 1-based columns counted in Unicode
 * code points. `toPosition` turns one into the UTF-16 position that LSP and the
 * editor count.
 */

import { HOME, STD } from "./commands.ts";

/** A range in Agda's terms: 1-based line and column, in code points; the end is exclusive. */
export interface SourceRange {
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
}

export interface Message {
  severity: "error" | "warning";
  /** Agda's name for the kind of message, such as `NotInScope`. */
  code?: string;
  /** The message without its first line's location. */
  text: string;
  /** Where in the document; absent for a message about no place or about another file. */
  range?: SourceRange;
}

export interface Goal {
  id: number;
  range: SourceRange;
  type: string;
}

/** A goal's context, as `Cmd_goal_type_context` answers it. */
export interface GoalContext {
  id: number;
  type: string;
  /** What the goal's `typeAux` adds: the type of the term given, for example. */
  have?: string;
  entries: { name: string; type: string; inScope: boolean }[];
}

/** What Agda says of a part of the document. Its places count the code points of a file from 1. */
export interface Highlight {
  from: number;
  /** The first place after it. */
  to: number;
  /** Agda's words for what it is: `["function", "operator"]`, `["error"]`. */
  atoms: string[];
  /** Where the name is bound, if Agda tells: the file by Agda's path, and the place in it. */
  bound?: { file: string; at: number };
}

/** Agda's answer to one command. */
export interface Response {
  /** After a load: whether Agda holds the module, perhaps with errors in it. */
  loaded: boolean;
  /** Errors and warnings. */
  messages: Message[];
  /** The goals (`?` and `{! !}`) after a load. */
  goals: Goal[];
  /** The metas that nothing solved and that are no goal, as `name : type`. */
  invisibleGoals: { name: string; type: string; range?: SourceRange }[];
  /** The modules a load checked (not the ones it read from interfaces), in order. */
  checked: string[];
  /** After a load that asked for it: what Agda said of the text's parts, in order. Of one it may say more later. */
  highlighting: Highlight[];
  context?: GoalContext;
  /** The answer of `Cmd_infer*`. */
  inferred?: string;
  /** The answer of `Cmd_compute*`. */
  normal?: string;
  /** The answer of `Cmd_why_in_scope*`: why a name is in scope, or that it is not. */
  whyInScope?: string;
  /** The answer of `Cmd_show_module_contents*`: the names a module holds, and the modules in it. */
  contents?: { names: { name: string; type: string }[]; modules: string[] };
  /** Lines that were no JSON: a crash, a failure to start. */
  other: string[];
}

interface Json {
  [key: string]: unknown;
}

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const str = (value: unknown): string => (typeof value === "string" ? value : "");

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** `file:6.7-8: error: [NotInScope]` and its variants: the location, severity and code of a message. */
const HEADER =
  /^(?:(?<file>[^\n]*?):)?(?<l1>\d+)\.(?<c1>\d+)(?:-(?:(?<l2>\d+)\.)?(?<c2>\d+))?(?:,[^\n]*)?: (?<severity>error|warning)(?:: (?:\[(?<code>[^\]\n]+)\]|(?<flag>-W\S+)))?/;

/** The same without a location, as a command's own messages are. */
const HEADER_BARE = /^(?<severity>error|warning)(?:: (?:\[(?<code>[^\]\n]+)\]|(?<flag>-W\S+)))?/;

/**
 * An Agda message as text, split into its location and the rest. `file` is the
 * path Agda knows the document by: a message about another file (a module
 * that failed to load) gets no range, and names the file in its text. The text
 * names the document's file as the page does, without the directory it is in.
 */
export function parseMessage(raw: string, file: string): Message {
  const message = split(raw, file);
  return { ...message, text: withoutPlaces(message.text.replaceAll(`${HOME}/`, "")) };
}

/**
 * Where Agda looked for a module are directories of this package. A reader learns instead what the
 * playground holds.
 */
const PLACES =
  /^(Failed to find source of module (?:(?! in any )[\s\S])+) in any of the\s+following\s+locations:\n((?: {2}.*\n)+)where \.AGDA denotes [\s\S]*?\.typ\)/;
function withoutPlaces(text: string): string {
  const found = PLACES.exec(text);
  if (!found) return text;
  const holds = found[2]?.includes(`  ${STD}/`)
    ? "a part of the standard library"
    : "Agda's built-in modules alone";
  return `${found[1]}: this playground holds ${holds}${text.slice(found[0].length)}`;
}

function split(raw: string, file: string): Message {
  const newline = raw.indexOf("\n");
  const first = newline < 0 ? raw : raw.slice(0, newline);
  const rest = newline < 0 ? "" : raw.slice(newline + 1);
  const join = (...parts: string[]) => parts.filter((s) => s !== "").join("\n");

  const placed = HEADER.exec(first);
  if (placed?.groups) {
    const g = placed.groups;
    const line = Number(g["l1"]);
    const column = Number(g["c1"]);
    const message: Message = {
      severity: g["severity"] === "warning" ? "warning" : "error",
      text: join(first.slice(placed[0].length).trim(), rest),
    };
    const code = g["code"] ?? g["flag"];
    if (code !== undefined) message.code = code;
    if (g["file"] === undefined || g["file"] === file)
      message.range = {
        line,
        column,
        endLine: g["l2"] === undefined ? line : Number(g["l2"]),
        endColumn: g["c2"] === undefined ? column + 1 : Number(g["c2"]),
      };
    else message.text = join(`in ${g["file"]}:${line}.${column}`, message.text);
    return message;
  }
  const bare = HEADER_BARE.exec(first);
  if (bare?.groups) {
    const message: Message = {
      severity: bare.groups["severity"] === "warning" ? "warning" : "error",
      text: join(first.slice(bare[0].length).trim(), rest),
    };
    const code = bare.groups["code"] ?? bare.groups["flag"];
    if (code !== undefined) message.code = code;
    return message;
  }
  return { severity: "error", text: raw };
}

function sourceRange(value: unknown): SourceRange | undefined {
  // `range` is a list of intervals; a goal has one.
  const first = Array.isArray(value) ? (value[0] as unknown) : value;
  if (!isObject(first)) return undefined;
  const start = first["start"];
  const end = first["end"];
  if (!isObject(start) || !isObject(end)) return undefined;
  return {
    line: Number(start["line"]),
    column: Number(start["col"]),
    endLine: Number(end["line"]),
    endColumn: Number(end["col"]),
  };
}

function goalOf(entry: unknown): Goal | undefined {
  if (!isObject(entry)) return undefined;
  const object = entry["constraintObj"];
  if (!isObject(object) || typeof object["id"] !== "number") return undefined;
  const range = sourceRange(object["range"]);
  if (range === undefined) return undefined;
  return { id: object["id"], range, type: str(entry["type"]) };
}

function highlightOf(entry: unknown): Highlight[] {
  if (!isObject(entry)) return [];
  const [from, to] = list(entry["range"]);
  if (typeof from !== "number" || typeof to !== "number") return [];
  const site = entry["definitionSite"];
  const bound = isObject(site) && { file: str(site["filepath"]), at: Number(site["position"]) };
  return [{ from, to, atoms: list(entry["atoms"]).map(str), ...(bound ? { bound } : {}) }];
}

const text = (value: unknown): string =>
  typeof value === "string" ? value : str((value as Json | undefined)?.["message"]);

function display(info: Json, file: string, into: Response): void {
  switch (info["kind"]) {
    case "Error": {
      if (isObject(info["error"])) into.messages.push(parseMessage(text(info["error"]), file));
      for (const w of list(info["warnings"])) into.messages.push(parseMessage(text(w), file));
      break;
    }
    case "AllGoalsWarnings": {
      into.loaded = true;
      for (const e of list(info["errors"])) into.messages.push(parseMessage(text(e), file));
      for (const w of list(info["warnings"])) into.messages.push(parseMessage(text(w), file));
      for (const g of list(info["visibleGoals"])) {
        const goal = goalOf(g);
        if (goal) into.goals.push(goal);
      }
      for (const g of list(info["invisibleGoals"])) {
        if (!isObject(g)) continue;
        const object = g["constraintObj"];
        const name = isObject(object) ? str(object["name"]) : "";
        const at = isObject(object) ? sourceRange(object["range"]) : undefined;
        into.invisibleGoals.push({
          name: name || "_",
          type: str(g["type"]),
          ...(at ? { range: at } : {}),
        });
      }
      break;
    }
    case "InferredType":
      into.inferred = str(info["expr"]);
      break;
    case "NormalForm":
      into.normal = str(info["expr"]);
      break;
    case "ModuleContents":
      into.contents = {
        names: list(info["contents"]).flatMap((e) =>
          isObject(e) ? [{ name: str(e["name"]), type: str(e["term"]) }] : [],
        ),
        modules: list(info["names"]).map(str),
      };
      break;
    case "WhyInScope":
      into.whyInScope = str(info["message"]);
      break;
    case "GoalSpecific": {
      const goalInfo = info["goalInfo"];
      const point = info["interactionPoint"];
      if (!isObject(goalInfo) || !isObject(point)) break;
      if (goalInfo["kind"] === "InferredType") into.inferred = str(goalInfo["expr"]);
      if (goalInfo["kind"] !== "GoalType") break;
      const aux = goalInfo["typeAux"];
      into.context = {
        id: Number(point["id"]),
        type: str(goalInfo["type"]),
        entries: list(goalInfo["entries"]).flatMap((e) =>
          isObject(e)
            ? [
                {
                  name: str(e["reifiedName"]) || str(e["originalName"]),
                  type: str(e["binding"]),
                  inScope: e["inScope"] !== false,
                },
              ]
            : [],
        ),
      };
      if (isObject(aux) && aux["kind"] === "GoalAndHave") into.context.have = str(aux["expr"]);
      break;
    }
  }
}

/**
 * Agda's answer to one command, from the lines it printed for it. `file` is the document's path, as
 * Agda names it.
 */
export function parseResponse(lines: readonly string[], file: string): Response {
  const response: Response = {
    loaded: false,
    messages: [],
    goals: [],
    invisibleGoals: [],
    checked: [],
    highlighting: [],
    other: [],
  };
  for (const raw of lines) {
    const line = raw.replace(/^(?:JSON> )+/, "").trim();
    if (line === "") continue;
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      response.other.push(line);
      continue;
    }
    if (!isObject(value)) continue;
    if (value["kind"] === "RunningInfo") {
      const m = /^\s*Checking (\S+) \(/.exec(str(value["message"]));
      if (m?.[1] !== undefined) response.checked.push(m[1]);
    } else if (value["kind"] === "DisplayInfo" && isObject(value["info"])) {
      display(value["info"], file, response);
    } else if (value["kind"] === "HighlightingInfo" && isObject(value["info"])) {
      response.highlighting.push(...list(value["info"]["payload"]).flatMap(highlightOf));
    }
  }
  return response;
}

/** A position in the document from Agda's line and column (1-based, code points). */
export function toPosition(
  document: string,
  line: number,
  column: number,
): { line: number; character: number } {
  const text = document.split("\n")[line - 1] ?? "";
  let character = 0;
  let points = 0;
  for (const point of text) {
    if (points >= column - 1) break;
    character += point.length;
    points++;
  }
  // A column past the line's end counts one per missing code point.
  return { line: line - 1, character: character + Math.max(0, column - 1 - points) };
}
