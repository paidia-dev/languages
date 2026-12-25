/**
 * deduxit's WebAssembly module, and the shape of its answers. Every call
 * takes JSON text (or plain text) and returns text; a failing call throws the
 * error's JSON, `{ code, kind, message, setting?, details? }`, as a string.
 * `call` turns that into a `Failure`.
 *
 * The settings are the module's own, the tab's, but for the colours: bounds on work and
 * memory, no clock (a search ends at its work bound), one thread.
 */
import init, * as dx from "deduxit-web";

export type Dx = typeof dx;
export const deduxit: Dx = dx;

/** The font of the drawings as a style sheet (`font.py`), once loaded. */
let font = "";

/** Loads the module and the font from the package's files (`fetch` answers only those). */
export async function load(): Promise<void> {
  [font] = await Promise.all([
    fetch("font.css").then((file) => file.text()),
    init({ module_or_path: fetch("deduxit_web_bg.wasm") }),
  ]);
}

/**
 * A drawing with its font in it: deduxit only names the font, and an image on a page cannot use
 * the page's, so each reader would see another one.
 */
export const withFont = (svg: string): string =>
  svg.replace(/<\/svg>\s*$/, () => `<style>${font}</style></svg>`);

/**
 * The tab's defaults, but a drawing takes the page's colours, as it is read on a dark page too, and
 * an exported file is whole, with the packages and libraries it needs.
 */
const settings = {
  export: {
    latex: { form: "standalone" },
    typst: { form: "standalone" },
    rocq: { form: "standalone" },
    svg: {
      text: "currentColor",
      line: "currentColor",
      link: "currentColor",
      par: "var(--pg-blue, #0072b2)",
      input: "var(--pg-blue, #0072b2)",
      highlight: "var(--pg-orange, #d55e00)",
      dominator: "var(--pg-purple, #cc79a7)",
    },
  },
};

/** The settings every call passes. */
export const SETTINGS = JSON.stringify(settings);

/** The same, for a derivation drawn as a Fitch proof. */
export const FITCH = JSON.stringify({ ...settings, view: { layout: "fitch" } });

/** What a failing call threw. */
export class Failure extends Error {
  readonly code: string;
  readonly kind: string;
  readonly details: Record<string, unknown>;
  constructor(code: string, kind: string, message: string, details: Record<string, unknown>) {
    super(message);
    this.code = code;
    this.kind = kind;
    this.details = details;
  }
  /** The span in the text the call read, as UTF-16 offsets, if the error has one. */
  get span(): { start: number; end: number } | undefined {
    const span = this.details["span_utf16"] ?? this.details["span"];
    if (typeof span !== "object" || span === null) return undefined;
    const { start, end } = span as { start?: unknown; end?: unknown };
    return typeof start === "number" && typeof end === "number" ? { start, end } : undefined;
  }
}

/** The error a call threw, whatever it threw. */
export function failureOf(thrown: unknown): Failure {
  if (thrown instanceof Failure) return thrown;
  const text = typeof thrown === "string" ? thrown : thrown instanceof Error ? thrown.message : "";
  try {
    const value = JSON.parse(text) as Record<string, unknown>;
    if (typeof value === "object" && value !== null && typeof value["message"] === "string") {
      const details = value["details"];
      return new Failure(
        typeof value["code"] === "string" ? value["code"] : "error",
        typeof value["kind"] === "string" ? value["kind"] : "error",
        value["message"],
        typeof details === "object" && details !== null ? (details as Record<string, unknown>) : {},
      );
    }
  } catch {
    // Not JSON: a trap or a message of the runtime.
  }
  return new Failure("error", "error", text || "deduxit failed", {});
}

/** Runs a call and reads its JSON answer; a failure is thrown as a `Failure`. */
export function call<T>(run: () => string): T {
  try {
    return JSON.parse(run()) as T;
  } catch (thrown) {
    throw failureOf(thrown);
  }
}

/** Runs a call whose answer is text (a drawing, an export). */
export function callText(run: () => string): string {
  try {
    return run();
  } catch (thrown) {
    throw failureOf(thrown);
  }
}

/** Runs a call and gives its answer, or what it failed with. */
export function attempt<T>(run: () => T): T | Failure {
  try {
    return run();
  } catch (thrown) {
    return failureOf(thrown);
  }
}

/** A session's start or step: the session document and what a front end shows of it. */
export interface Started<V> {
  session: unknown;
  view: V;
  outcome?: Outcome;
  refused?: unknown;
}

/** An outcome of ordinary logic, linear logic or a modal system, in the keys that the server reads. */
export interface Outcome {
  verdict: "valid" | "not_valid" | "unknown" | "proved" | "unprovable";
  reason?: { kind: string; limit?: number; [key: string]: unknown };
  refutation?: { kind: string; [key: string]: unknown };
  logic?: string;
  system?: string;
  mode?: string;
  countermodel?: { model: Kripke };
  structure?: { sequent: unknown; structure: Structure };
  search?: { method?: string };
}

/** A Kripke model: each world's atoms and the worlds it sees. */
export interface Kripke {
  worlds: { atoms: string[]; arrows?: number[] }[];
  world: number;
}

/** A finite structure for a first-order sequent. */
export interface Structure {
  size: number;
  constants?: unknown[];
  functions?: unknown[];
  predicates?: [string, number[][]][];
}

/** The text of an SVG drawing's `<desc>`: deduxit's description of it for a screen reader. */
export function descriptionOf(svg: string): string {
  const match = /<desc>([\s\S]*?)<\/desc>/.exec(svg);
  return match?.[1] ? unescapeXml(match[1]) : "";
}

export function unescapeXml(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}
