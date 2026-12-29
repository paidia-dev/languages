/**
 * The worker of the package for formulas: Temml turns the LaTeX into MathML (formulas.ts), which the page
 * draws, and Speech Rule Engine reads it out, in words and in Braille (speech.ts).
 */
import type { Item } from "@paidia/protocol";
import { type ProduceContext, type Server, serve } from "@paidia/worker";
import temml from "temml/temml.js";
import { Checks } from "../checks.ts";
import { count, note } from "../show.ts";
import { COMMANDS, command, ENVIRONMENTS } from "./commands.ts";
import { drawn, type Formula, type Reading, read } from "./formulas.ts";
import { loadSpeech, localeOf, type Voice } from "./speech.ts";

const FORMULA = "application/mathml+xml";
const STYLES: Record<string, Pick<Voice, "domain" | "style">> = {
  clearspeak: { domain: "clearspeak" },
  mathspeak: { domain: "mathspeak" },
  brief: { domain: "mathspeak", style: "brief" },
  superbrief: { domain: "mathspeak", style: "sbrief" },
};

async function start(): Promise<Server> {
  const speech = await loadSpeech();
  let newest: { text: string; reading: Reading } | undefined;
  const reading = (text: string): Reading => {
    if (newest?.text !== text) newest = { text, reading: read(text) };
    return newest.reading;
  };
  const say = (formulas: Formula[], voice: Voice) =>
    speech.read(
      formulas.map(({ mathml }) => mathml),
      voice,
    );
  /** An output's items. After them stands what is wrong, in full once: the outputs are shown together. */
  const answer = ({ document }: ProduceContext, items: Item[], full = false) => {
    const { formulas, faults } = reading(document.text);
    const wrong = faults.filter((f) => f.severity === 1).length;
    if (wrong > 0)
      items.push(
        full
          ? { kind: "application/vnd.playground.diagnostics+json", data: faults }
          : note(`Left out: ${count(wrong, "formula")} with a mistake.`),
      );
    else if (formulas.length === 0) items.push(note("There is no formula yet."));
    return { status: wrong > 0 ? ("error" as const) : ("ok" as const), items };
  };
  return {
    name: "latex-math",
    version: `Temml ${temml.version}, Speech Rule Engine ${speech.version}`,
    capabilities: { completionProvider: { triggerCharacters: ["\\", "{"] } },
    diagnose: ({ text }) => reading(text).faults,
    hover: async ({ text, settings }, { line, character }) => {
      const words = (text.split("\n")[line] ?? "").matchAll(/\\[a-zA-Z]+/g);
      const name = [...words].find(
        (w) => w.index <= character && character <= w.index + w[0].length,
      );
      const found = command(name?.[0] ?? "");
      if (!found) return null;
      const use = found.name + ["{a}", "{b}", "{c}"].slice(0, found.takes).join("");
      const { formulas } = read(use);
      // As the reader hears the formulas, if they chose a language.
      const language = settings?.["spoken"]?.options?.["language"] ?? "page";
      const [said] = await say(formulas, { locale: language === "page" ? "en" : language });
      if (!said) return null;
      return `\`${use}\`${found.symbol ? ` ${found.symbol}` : ""}: ${said}`;
    },
    completion: ({ text }, { line, character }) => {
      const lines = text.split("\n");
      const before = lines[line]?.slice(0, character) ?? "";
      const after = lines[line]?.slice(character) ?? "";
      const item = (from: number, label: string, newText: string, detail = "") => ({
        label,
        kind: 14,
        ...(detail ? { detail } : {}),
        insertTextFormat: 2 as const,
        textEdit: {
          range: { start: { line, character: from }, end: { line, character } },
          newText,
        },
      });
      const environment = /\\(begin|end)\{([a-zA-Z*]*)$/.exec(before);
      if (environment) {
        const from = character - (environment[2] ?? "").length;
        const close = after.startsWith("}") ? "" : "}";
        return ENVIRONMENTS.map((name) => item(from, name, name + close));
      }
      const typed = /(?<!\\)(?:\\\\)*(\\[a-zA-Z]*)$/.exec(before)?.[1];
      if (typed === undefined) return [];
      return COMMANDS.map(({ name, symbol, takes }) => {
        const places = after.startsWith("{") ? 0 : takes;
        const braces = Array.from({ length: places }, (_, n) => `{$${n + 1}}`).join("");
        return item(character - typed.length, name, `\\${name}${braces}`, symbol);
      });
    },
    sideBySide: ["formula", "spoken", "braille"],
    produce: {
      formula: async (ctx) => {
        const { formulas } = reading(ctx.document.text);
        const lang = localeOf(ctx.host.locale);
        const words = await say(formulas, { locale: lang });
        const items = formulas.map(
          ({ mathml, range }, n): Item => ({
            kind: FORMULA,
            data: { mathml: drawn(mathml), alt: words[n] || "Formula" },
            source: range,
            lang,
          }),
        );
        return answer(ctx, items, true);
      },
      spoken: async (ctx) => {
        const { formulas } = reading(ctx.document.text);
        const { language = "page", style = "clearspeak" } = ctx.options ?? {};
        const lang = language === "page" ? localeOf(ctx.host.locale) : language;
        const words = await say(formulas, { locale: lang, ...STYLES[style] });
        // One item for each formula, with nothing but its words: a voice can say it as it stands.
        const items = formulas.map(
          ({ range }, n): Item => ({
            ...{ kind: "text/plain", data: `${words[n]}\n`, source: range },
            lang,
          }),
        );
        return answer(ctx, items);
      },
      braille: async (ctx) => {
        const { formulas } = reading(ctx.document.text);
        const written = await speech.braille(formulas.map(({ mathml }) => mathml));
        const items = formulas.map(({ range }, n): Item => {
          const one = written[n];
          const text =
            one && "cells" in one
              ? one.cells
              : `No Braille: Speech Rule Engine has none for ${one?.unknown.join(" ")}`;
          return { kind: "text/plain", data: `${text}\n`, source: range };
        });
        return answer(ctx, items);
      },
      check: async (ctx) => {
        if (ctx.tests === undefined) return { status: "ok" };
        const checks = new Checks(ctx);
        const voice: Voice = { locale: localeOf(ctx.host.locale), domain: "mathspeak" };
        /** How each formula is read, and its Braille, which tells brackets apart; no space in it counts. */
        const both = async (formulas: Formula[]) => {
          const words = await say(formulas, voice);
          const written = await speech.braille(formulas.map(({ mathml }) => mathml));
          return words.map((said, n) => ({
            said,
            signs: JSON.stringify(written[n]).replaceAll("\u2800", ""),
          }));
        };
        const wanted = read(ctx.tests);
        const { formulas, faults } = reading(ctx.document.text);
        const got = await both(formulas);
        (await both(wanted.formulas)).forEach(({ said, signs }, n) => {
          const name = wanted.formulas[n]?.name || `Formula ${n + 1}`;
          const ok = got.some((one) => one.said === said && one.signs === signs);
          const near = got[n] ?? got[0];
          checks.add({
            name,
            ok,
            ...(ok
              ? {}
              : !near
                ? { message: "There is no formula yet." }
                : near.said === said
                  ? { message: `It is read as it should be, and written with other signs: ${said}` }
                  : { expected: said, got: near.said }),
          });
        });
        for (const { message } of wanted.faults)
          checks.add({ name: "The page's test", ok: false, message });
        const status = checks.close("tests.tex");
        return faults.some((f) => f.severity === 1) ? answer(ctx, [], true) : { status };
      },
    },
  };
}

serve(start());
