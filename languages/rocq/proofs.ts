/**
 * The verdicts on a page's proofs in Rocq (`check`; docs/plan.md L92). The page's tests state theorems and leave
 * them open (`Admitted`, or `Parameter`); the reader's text must prove each. Rocq itself says whether it does:
 * one hidden document has the page's hidden lines, the tests in a module, the reader's text in another, and then
 * a few commands on lines of their own, whose messages are the answer. Nobody knows the names of the modules.
 *
 * The tests come first, so nothing of the reader's changes what the page asks. For each theorem they end with a module type that has
 * it alone, and the reader's module must have that type: the kernel compares the two statements as it holds them, and
 * no term is read. The end of the reader's module takes back its notations, coercions, scopes and options. Pure:
 * the adapter has Rocq check it.
 */
import type { Verdict } from "../checks.ts";
import { type Diagnostic, INFORMATION } from "./render.ts";

export interface Asked {
  /** The page's hidden lines, each with its end. */
  hidden: string;
  /** What they declare, as coq-lsp's list of symbols has it. */
  given: readonly string[];
  tests: string;
  /** What the tests declare. */
  stated: readonly string[];
  /** The names of which the tests print the assumptions: the page allows those. */
  allowed: readonly string[];
  /** The reader's text, without the hidden lines. */
  text: string;
  /** The ends of the modules' names. */
  secret: string;
}

export interface Judged {
  text: string;
  /** The verdicts, from Rocq's messages on `text`; or what is wrong with the tests. */
  read(messages: readonly Diagnostic[]): Verdict[] | { wrong: string };
}

/** The name that a sentence `Print Assumptions name.` has. */
export const assumptionsOf = (sentence: string): string | undefined =>
  /^Print\s+Assumptions\s+([^\s()"]+)\s*\.$/.exec(sentence.trim())?.[1];

const isError = ({ severity = 1 }: Diagnostic) => severity === 1;

/** What Rocq's answer to `Print Assumptions` lists: each axiom with its type, or whatever else it says. */
export function assumptions(answer: string): string[] {
  if (answer.trim() === "Closed under the global context") return [];
  const entries: string[] = [];
  for (const line of answer.trimEnd().split("\n")) {
    if (/^(?:Axioms|Section Variables):$/.test(line)) continue;
    if (/^\s/.test(line) && entries.length > 0) entries.push(`${entries.pop()}\n${line}`);
    else entries.push(line);
  }
  return entries;
}

/** The name of the axiom that an entry gives with its type. */
const axiomIn = (entry: string) => /^(\S+)(?: :|$)/m.exec(entry)?.[1];

/** The type in Rocq's answer to `Check @name`, on one line. */
const typeOf = (answer: string) => answer.replace(/^\S+\s*:\s*/, "").replace(/\s*\n\s*/g, " ");

/** The first error in the lines from `from` up to `to`, as a line of the tests. */
export function firstError(messages: readonly Diagnostic[], from: number, to: number) {
  const [first] = messages
    .filter((d) => isError(d) && d.range.start.line >= from && d.range.start.line < to)
    .sort((a, b) => a.range.start.line - b.range.start.line);
  return first && `line ${first.range.start.line - from + 1}: ${first.message.trim()}`;
}

const OPENED =
  /\b(?:Section|Module(?:\s+Type)?(?:\s+(?:Import|Export))?)\s+([\p{L}_][\p{L}\p{N}_']*)/gu;

/** The names of what a text may leave open, the last first: also those that it ends, or only speaks of. */
const opened = (text: string) => [...text.matchAll(OPENED)].map(([, name]) => name).reverse();

/**
 * `Unset Universe Checking`, whatever stands between the words. In Rocq 9.1 it lasts, unsaid, after the end of a
 * module that has it: `Print Assumptions` then calls a proof of anything closed.
 */
const LAX = /\bUniverse\b[\s\S]*\bChecking\b/;

/** The document that Rocq checks for the verdicts, and how to read them. */
export function judge({ hidden, given, tests, stated, allowed, text, secret }: Asked): Judged {
  const page = `Page_${secret}`;
  const own = `Text_${secret}`;
  const lines = hidden.split("\n").slice(0, -1);
  /** Adds a command, and gives its line. */
  const say = (command: string) => lines.push(command) - 1;

  say(`Module ${page}.`);
  const first = lines.length;
  lines.push(...tests.split("\n"));
  const end = lines.length;
  const wanted = [...new Set(stated)].map((name, at) => {
    const type = `type_${at}`;
    // A name in a module of the tests' own is none here, and is not asked for.
    say(`Definition ${type} := ltac:(let t := type of @${name} in exact t).`);
    say(`Module Type Asks_${at}. Parameter ${name} : ${type}. End Asks_${at}.`);
    return {
      name,
      expected: say(`Check @${name}.`),
      rests: say(`Print Assumptions ${name}.`),
    };
  });
  const free = [...new Set([...given, ...allowed])].map((name, at) => {
    say(`Definition given_${at} := @${name}.`);
    return `${page}.given_${at}`;
  });
  say(`End ${page}.`);

  say(`Module ${own}.`);
  lines.push(...text.split("\n"));
  // Of these, what has nothing to end fails, and changes nothing.
  say("Abort All.");
  for (const name of opened(text)) say(`End ${name}.`);
  const shown = wanted.map(({ name }) => say(`Check @${name}.`));
  say(`End ${own}.`);
  // Rocq prints the shortest name that is clear at a place: what is compared is printed here, at one place.
  const known = free.map((name) => say(`Print Assumptions ${name}.`));
  const answers = wanted.map(({ name }, at) => ({
    fits: say(`Module Fits_${at} : ${page}.Asks_${at} := ${own}.`),
    rests: say(`Print Assumptions ${own}.${name}.`),
  }));

  return {
    text: `${lines.join("\n")}\n`,
    read(messages) {
      const wrong = firstError(messages, first, end);
      if (wrong !== undefined) return { wrong };
      const failed = new Set(messages.filter(isError).map((d) => d.range.start.line));
      /** What a command answered; nothing where it failed or did not come to run. */
      const said = (line: number) =>
        failed.has(line)
          ? undefined
          : messages.find((d) => d.severity === INFORMATION && d.range.start.line === line)
              ?.message;

      const fine = new Set(known.flatMap((line) => assumptions(said(line) ?? "")));
      const verdict = (at: number): Omit<Verdict, "name"> => {
        const { name, expected } = wanted[at] as (typeof wanted)[number];
        const { fits, rests } = answers[at] as (typeof answers)[number];
        const answer = said(rests);
        if (answer === undefined) return { ok: false, message: `The program has no \`${name}\`.` };
        if (LAX.test(text))
          return { ok: false, message: "The program switches off Rocq's check of universes." };
        // It is before `rests`, which was answered: so it ran.
        if (failed.has(fits)) {
          const values = {
            expected: typeOf(said(expected) ?? ""),
            got: typeOf(said(shown[at] ?? -1) ?? ""),
          };
          return values.expected === values.got
            ? { ok: false, message: "In its statement the same words mean something else." }
            : { ok: false, message: "Its statement is not the page's", ...values };
        }
        const others = assumptions(answer).filter((entry) => !fine.has(entry));
        if (others.some((entry) => axiomIn(entry) === `${own}.${name}`))
          return { ok: false, message: "It has no proof: it is an axiom, or admitted." };
        if (others.length === 0) return { ok: true };
        const names = others.map((entry) => {
          const axiom = axiomIn(entry);
          return (axiom ? `\`${axiom}\`` : entry).replaceAll(`${own}.`, "");
        });
        return {
          ok: false,
          message: `It rests on what is not proved, and the page does not allow: ${names.join(", ")}`,
        };
      };
      return wanted.flatMap(({ name, rests }, at) =>
        // Only what the tests leave open is asked for.
        assumptions(said(rests) ?? "").some((entry) => axiomIn(entry) === name)
          ? [{ name, ...verdict(at) }]
          : [],
      );
    },
  };
}
