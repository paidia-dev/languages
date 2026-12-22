/**
 * The language worker of the R package. An R of its own (engine.ts, editor.R) reads the reader's text and
 * runs nothing of it: its parser gives the syntax errors, and its environment the completions and the
 * arguments of functions. What a function does comes from R's help pages (docs.R), what the text itself
 * declares from scan.ts.
 *
 * The run worker is a separate one (run.ts), so that a program that never ends restarts the runner and not
 * the editor.
 */
import { type CompletionItem, type Diagnostic, type Position, serve } from "@paidia/worker";
import { loadR, type R } from "./engine.ts";
import { Help } from "./help.ts";
import { type Problem, problems } from "./messages.ts";
import { callAt, type Declaration, declarationOf, type Scan, scan } from "./scan.ts";

interface Config {
  /** The packages of the site's (modules/languages/r.nix), each with those it needs. */
  packages: Record<string, string[]>;
  /** The packages of R itself that are not attached from the start. */
  own: string[];
}

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

/** LSP's completion item kinds. */
const KIND: Record<string, number> = {
  function: 3,
  variable: 6,
  package: 9,
  argument: 10,
  keyword: 14,
  "data.frame": 21,
};

const KEYWORDS =
  "break else FALSE for function if Inf NA NA_character_ NA_integer_ NA_real_ NaN next NULL repeat TRUE while".split(
    " ",
  );

/** The offset of an LSP position (a line and a UTF-16 column) in `text`. */
function offsetOf(text: string, position: Position): number {
  let offset = 0;
  for (let line = 0; line < position.line; line++) {
    const next = text.indexOf("\n", offset);
    if (next < 0) return text.length;
    offset = next + 1;
  }
  return Math.min(offset + position.character, text.length);
}

function positionOf(text: string, offset: number): Position {
  const before = text.slice(0, offset);
  const start = before.lastIndexOf("\n") + 1;
  return { line: before.split("\n").length - 1, character: offset - start };
}

const code = (text: string) => `\`\`\`r\n${text}\n\`\`\``;

/** A function of the text's own, as its declaration says. */
const signatureOf = (d: Declaration) => `${d.name} <- function(${(d.parameters ?? []).join(", ")})`;

async function start() {
  const [{ make, bundles, need }, config, help] = await Promise.all([
    loadR(),
    fetch("config.json").then((r) => r.json() as Promise<Config>),
    fetch("help.json").then(async (r) => new Help(await r.json())),
  ]);
  const editor = () => make({ PLAYGROUND_EDITOR: "1" });
  let r: Promise<R> = editor();
  await r;
  let attached = new Map<string, Promise<void>>();

  /** Replaces an R that a call brought down, with the bundle loaded that it lacked. */
  const renew = async (broken: Promise<R>) => {
    if (r !== broken) return;
    (await broken).end();
    if (r !== broken) return;
    const { missing } = bundles;
    delete bundles.missing;
    r = editor();
    attached = new Map();
    if (missing !== undefined)
      await Promise.all((config.packages[missing] ?? [missing]).map((part) => need(part)));
    await r;
  };

  /** Loads a package and attaches it. Resolves too where that took a new R, which knows no package yet. */
  const load = async (name: string) => {
    const mine = r;
    await Promise.all([
      ...(config.packages[name] ?? []).map((part) => need(part)),
      fetch(`docs/${name}.json`).then(async (r) => help.add(name, await r.json())),
    ]);
    const engine = await mine;
    if (r !== mine) return;
    try {
      engine.call(".attach", name);
    } catch (error) {
      const lacked = bundles.missing !== undefined;
      await renew(mine);
      if (!lacked) throw error;
    }
  };

  /**
   * Attaches the packages that the text names, which the editor's R then knows. A second text that names
   * one waits for it too: else its functions would be unknown.
   */
  const attach = async (names: string[]) => {
    const wanted = names.filter(
      (name) => Object.hasOwn(config.packages, name) || config.own.includes(name),
    );
    for (let i = 0; i < wanted.length; ) {
      const name = wanted[i] as string;
      const [engine, known] = [r, attached];
      let done = known.get(name);
      if (done === undefined) {
        done = load(name);
        known.set(name, done);
        // One that failed may be asked for again.
        done.catch(() => known.delete(name));
      }
      await done;
      i = r === engine ? i + 1 : 0;
    }
  };

  /** Asks R; one that a text brought down is replaced. */
  const ask = async <T>(name: string, ...args: string[]): Promise<T | undefined> => {
    const mine = r;
    try {
      return JSON.parse((await mine).call(name, ...args)) as T;
    } catch {
      await renew(mine);
      return undefined;
    }
  };

  const diagnose = async (text: string): Promise<Diagnostic[]> => {
    await attach(scan(text).packages);
    const found = await ask<{ error?: string; unknown?: Problem[] }>(".check", text);
    return found === undefined ? [] : problems(found, text);
  };

  /** The function called at the cursor, with its arguments. */
  const signature = async (text: string, offset: number) => {
    const call = callAt(text, offset);
    if (call === undefined) return undefined;
    const own = declarationOf(scan(text).declarations, call.name, offset);
    const parameters =
      own?.kind === "function"
        ? own.parameters
        : (await ask<{ parameters: string[] } | null>(".signature", call.name))?.parameters;
    if (parameters === undefined) return undefined;
    const names = parameters.map((p) => p.replace(/\s*=.*$/s, ""));
    const dots = names.indexOf("...");
    let active = call.named === undefined ? call.argument : names.indexOf(call.named);
    if (active < 0 || active >= names.length) active = dots;
    return { call, own: own?.kind === "function", parameters, names, active };
  };

  const hover = async (text: string, position: Position): Promise<string | null> => {
    const found = scan(text);
    const offset = offsetOf(text, position);
    // Also just after a name.
    const at = found.tokens.findIndex(
      (t) => t.start <= offset && (offset < t.end || (offset === t.end && t.kind === "name")),
    );
    const token = found.tokens[at];
    if (token?.kind !== "name") return null;
    const previous = found.tokens[at - 1]?.text;
    const next = found.tokens[at + 1]?.text;
    if (previous === "$" || previous === "@") return null;
    const from = previous === "::" || previous === ":::" ? found.tokens[at - 2]?.text : undefined;
    // The name of an argument, in a call.
    if (next === "=") {
      const around = await signature(text, token.start);
      if (around?.names.includes(token.text) && !around.own) {
        const about = help.argument(around.call.name, token.text);
        const written = around.parameters[around.names.indexOf(token.text)] as string;
        return [code(written), ...(about === undefined ? [] : [about])].join("\n\n");
      }
    }
    const own = from === undefined && declarationOf(found.declarations, token.text, offset);
    if (own) {
      const line = positionOf(text, own.start).line + 1;
      const what =
        own.kind === "function"
          ? code(signatureOf(own))
          : `\`${own.name}\`${own.members ? `: ${own.members.map((m) => `\`${m}\``).join(", ")}` : ""}`;
      return `${what}\n\n${own.kind === "argument" ? "An argument" : "Set"} on line ${line}.`;
    }
    return help.describe(token.text, from) ?? null;
  };

  const completion = async (text: string, position: Position): Promise<CompletionItem[]> => {
    const offset = offsetOf(text, position);
    const line = text.slice(text.lastIndexOf("\n", offset - 1) + 1, offset);
    const word = /[\p{L}\p{N}._]*$/u.exec(line)?.[0] ?? "";
    const start = offset - word.length;
    // The word being typed declares nothing, and is no name to offer.
    const found: Scan = scan(`${text.slice(0, start)} ${text.slice(offset)}`);
    if (inText(text, offset)) return [];
    const before = text.slice(0, start);
    const items = new Map<string, CompletionItem>();
    const add = (label: string, kind: string, more: Partial<CompletionItem> = {}) => {
      if (!items.has(label)) items.set(label, { label, kind: KIND[kind] ?? 6, ...more });
    };

    const member = /([\p{L}\p{N}._]+)\$$/u.exec(before);
    if (member) {
      const own = declarationOf(found.declarations, member[1] as string, start);
      for (const name of own?.members ?? []) add(name, "variable");
    }
    const call = member ? undefined : callAt(text, start);
    if (call && /[(,]\s*$/.test(before)) {
      const around = await signature(text, start);
      for (const [i, name] of (around?.names ?? []).entries())
        if (name !== "...")
          add(name, "argument", {
            insertText: `${name} = `,
            detail: around?.parameters[i] as string,
            sortText: `0${name}`,
          });
    }
    if (!member && !/::$|@$/.test(before))
      for (const d of found.declarations)
        add(d.name, d.kind === "function" ? "function" : "variable", {
          ...(d.kind === "function" ? { detail: signatureOf(d) } : {}),
          sortText: `1${d.name}`,
        });
    // With nothing typed R would give all its names.
    if (word !== "" || /[$@]$|::$/.test(before)) {
      const known = await ask<{ items: { full: string; kind: string }[] }>(
        ".complete",
        logicalLine(text, offset),
      );
      for (const { full, kind } of known?.items ?? []) {
        const name = full.replace(/(?:::|\s*=\s*|\()$/, "").replace(/^.*(?:::|[$@])(?=.)/, "");
        if (name.startsWith(".") && !word.startsWith(".")) continue;
        const usage = help.usage(name);
        add(name, kind, {
          ...(kind === "argument" ? { insertText: `${name} = `, sortText: `0${name}` } : {}),
          ...(kind === "package" ? { insertText: `${name}::` } : {}),
          ...(usage === undefined || kind === "argument" ? {} : { detail: usage }),
        });
      }
    }
    if (word !== "" && !member && !/::$/.test(before))
      for (const keyword of KEYWORDS) if (keyword.startsWith(word)) add(keyword, "keyword");
    return [...items.values()];
  };

  serve({
    name: "r",
    capabilities: {
      completionProvider: { triggerCharacters: ["$", ":", "@"] },
      signatureHelpProvider: { triggerCharacters: ["(", ","] },
      definitionProvider: true,
    },
    diagnose: (document) => {
      texts.set(document.uri, document.text);
      return diagnose(document.text);
    },
    hover: (document, position) => hover(document.text, position),
    completion: (document, position) => completion(document.text, position),
    requests: {
      "textDocument/signatureHelp": async (params) => {
        const { textDocument, position } = params as Place;
        const text = texts.get(textDocument.uri) ?? "";
        const around = await signature(text, offsetOf(text, position));
        if (around === undefined) return null;
        const label = `${around.call.name}(${around.parameters.join(", ")})`;
        return {
          signatures: [
            {
              label,
              parameters: around.parameters.map((p, i) => {
                const about = around.own
                  ? undefined
                  : help.argument(around.call.name, around.names[i] as string);
                return {
                  label: p,
                  ...(about === undefined
                    ? {}
                    : { documentation: { kind: "markdown", value: about } }),
                };
              }),
            },
          ],
          activeSignature: 0,
          ...(around.active < 0 ? {} : { activeParameter: around.active }),
        };
      },
      "textDocument/definition": (params) => {
        const { textDocument, position } = params as Place;
        const text = texts.get(textDocument.uri) ?? "";
        const offset = offsetOf(text, position);
        const { tokens, declarations } = scan(text);
        const token = tokens.find((t) => t.start <= offset && offset <= t.end && t.kind === "name");
        const own = token && declarationOf(declarations, token.text, offset);
        if (!own) return null;
        return {
          uri: textDocument.uri,
          range: { start: positionOf(text, own.start), end: positionOf(text, own.end) },
        };
      },
    },
  });
}

interface Place {
  textDocument: { uri: string };
  position: Position;
}

/** The open documents, which a request names by address. */
const texts = new Map<string, string>();

/** Whether the cursor is in a string or a comment. */
function inText(text: string, offset: number): boolean {
  const start = text.lastIndexOf("\n", offset - 1) + 1;
  let quote: string | undefined;
  for (let i = start; i < offset; i++) {
    const c = text[i];
    if (quote !== undefined) {
      if (c === "\\") i++;
      else if (c === quote) quote = undefined;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === "#") return true;
  }
  return quote !== undefined;
}

/** The text before the cursor from where its call begins, on one line: R completes a line. */
function logicalLine(text: string, offset: number): string {
  const before = text.slice(Math.max(0, offset - 2000), offset);
  const lines = before.split("\n");
  let from = lines.length - 1;
  while (from > 0 && /[,(]\s*$/.test(lines[from - 1] as string)) from--;
  return lines.slice(from).join(" ");
}

world.starting(start());
