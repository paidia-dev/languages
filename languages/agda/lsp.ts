/**
 * The language-server worker of the Agda package: diagnostics, hover and
 * completion. Agda has no server that needs no blocking stdin (the Agda
 * Language Server reads stdin like Agda's own interaction mode, which here
 * would need SharedArrayBuffer: the framework's docs/plan.md D7), so this is a small one
 * around Agda itself. A check loads the document in a fresh Agda (./engine.ts)
 * and drops it. If the document loads, the same run asks for all that the
 * editor may want of it: the names in scope with their types and the goals'
 * contexts (docs/plan.md L81), as they are written and for a limited time,
 * since the diagnostics wait for it. Diagnostics and hover answer from that
 * check until the text changes; completion offers the names in scope at the
 * last load that worked. A classic worker (a module worker made from a blob:
 * URL does not start in Chromium inside the frame's opaque origin).
 *
 * A check is synchronous, and a keystroke sends a change: diagnostics wait a
 * moment and give up when a newer version has arrived by then, so that typing
 * does not queue a check per key.
 */
import { serve } from "@paidia/worker";
import type { CompletionItem, Diagnostic, TextDocument } from "@paidia/worker";
import { contains, diagnosticsOf, stoppedDiagnostic } from "./convert.ts";
import { commands } from "./commands.ts";
import { type Agda, loadAgda, run } from "./load.ts";
import { KEYWORDS, nameAt, nameOpened, namesIn, openings, unlisted } from "./names.ts";
import type { Goal, GoalContext, Response } from "./messages.ts";

/** How long the questions after a load may take, by how long it took (milliseconds). */
const LIMIT = (load: number) => Math.max(500, load / 4);

interface Checked {
  diagnostics: Diagnostic[];
  /** The type of each name in scope, by the name as the document writes it. */
  types: Map<string, string>;
  goals: { goal: Goal; context: GoalContext | undefined }[];
}

/** The names in scope: without a module's name before them (under ""), and after each module's. */
type Scope = Map<string, CompletionItem[]>;

/** An operator is declared as `_+_`. */
const candidates = (name: string): string[] =>
  /^[\p{L}\p{N}_'-]/u.test(name) ? [name] : [name, `_${name}_`];

function start(agda: Agda) {
  const latest = new Map<string, number>();
  const checks = new Map<string, { text: string; checked: Promise<Checked> }>();
  const scopes = new Map<string, Scope>();

  /** The check of the document as it stands; one of the same text is not made again. */
  function check({ uri, text }: TextDocument): Promise<Checked> {
    const known = checks.get(uri);
    if (known?.text === text) return known.checked;
    const checked = load(uri, text);
    checks.set(uri, { text, checked });
    // The library did not come: the next request tries again.
    checked.catch(() => {
      if (checks.get(uri)?.checked === checked) checks.delete(uri);
    });
    return checked;
  }

  async function load(uri: string, text: string): Promise<Checked> {
    const opened = openings(text);
    const contents = new Map<string, Response["contents"]>();
    const contexts = new Map<number, GoalContext>();
    const types = new Map<string, string>();
    const r = await run(
      agda,
      text,
      function* (file): Generator<string, void, Response> {
        const { goals } = yield commands.load(file);
        for (const module of new Set(["", ...opened.map((o) => o.module)]))
          contents.set(module, (yield commands.contents(file, module)).contents);
        for (const { id } of goals) {
          const { context } = yield commands.goalContext(file, id, "AsIs");
          if (context) contexts.set(id, context);
        }
        for (const name of unlisted(text).flatMap(candidates)) {
          const { inferred } = yield commands.infer(file, name, "AsIs");
          if (inferred !== undefined) types.set(name, inferred);
        }
      },
      LIMIT,
    );
    const [answer] = r.responses;
    if (answer === undefined)
      return {
        diagnostics: [stoppedDiagnostic(r.crash ?? "no answer")],
        types,
        goals: [],
      };

    // Nothing is in scope after a load that failed.
    if (contents.get("") !== undefined) {
      const scope = scopeOf(contents, opened);
      scopes.set(uri, scope);
      for (const [module, items] of scope)
        for (const { label, detail } of items)
          if (detail !== undefined) types.set(module === "" ? label : `${module}.${label}`, detail);
    }
    return {
      diagnostics: diagnosticsOf(text, answer),
      types,
      goals: answer.goals.map((goal) => ({ goal, context: contexts.get(goal.id) })),
    };
  }

  serve({
    name: "agda",
    version: "2.9.0",
    capabilities: { completionProvider: { triggerCharacters: ["."] } },
    diagnose: async (document) => {
      latest.set(document.uri, document.version);
      await new Promise((resolve) => setTimeout(resolve, 250));
      if (latest.get(document.uri) !== document.version) return [];
      return (await check(document)).diagnostics;
    },

    hover: async (document, position) => {
      const line = document.text.split("\n")[position.line] ?? "";
      const name = nameAt(line, position.character);
      if (name === "") return null;
      const { types, goals } = await check(document);
      const known = candidates(name).find((n) => types.has(n));
      // A goal shows its context; a name written in one, its type.
      const here = goals.find(({ goal }) => contains(document.text, goal.range, position));
      if (here && (known === undefined || /[?{!}]/.test(line[position.character] ?? ""))) {
        const { goal, context } = here;
        const lines = [`?${goal.id} : ${context?.type ?? goal.type}`];
        for (const e of context?.entries ?? []) if (e.inScope) lines.push(`${e.name} : ${e.type}`);
        return `\`\`\`agda\n${lines.join("\n")}\n\`\`\``;
      }
      return known === undefined ? null : `\`\`\`agda\n${known} : ${types.get(known)}\n\`\`\``;
    },

    completion: (document, position) => {
      const scope = scopes.get(document.uri);
      // After `Nat.`, the names of that module: the editor puts one behind the dot.
      const before = (document.text.split("\n")[position.line] ?? "").slice(0, position.character);
      const qualifier = /([^\s(){};"@]+)\.[^\s(){};"@.]*$/.exec(before)?.[1];
      if (qualifier !== undefined) return scope?.get(qualifier) ?? [];
      const items = scope?.get("") ?? [];
      const labels = new Set([...KEYWORDS, ...items.map(({ label }) => label)]);
      return [
        ...KEYWORDS.map((label) => ({ label, kind: 14 })),
        ...items,
        // What was written since the last load that worked.
        ...namesIn(document.text)
          .filter((name) => !labels.has(name))
          .map((label) => ({ label, kind: 6 })),
      ];
    },
  });
}

/** The names in scope from what the document's own module and those it opens hold. */
function scopeOf(
  contents: ReadonlyMap<
    string,
    { names: { name: string; type: string }[]; modules: string[] } | undefined
  >,
  opened: ReturnType<typeof openings>,
): Scope {
  const scope: Scope = new Map();
  const items = (module: string): CompletionItem[] => {
    const held = contents.get(module);
    return [
      ...(held?.names ?? []).map(({ name, type }) => ({
        label: name,
        kind: /^(?:Set|Prop)\b|→.*(?:Set|Prop)[₀-₉]*$/u.test(type) ? 22 : 3,
        detail: type,
      })),
      ...(held?.modules ?? []).map((label) => ({ label, kind: 9 })),
    ];
  };
  const open = new Map(items("").map((item) => [item.label, item]));
  for (const opening of opened) {
    const all = items(opening.module);
    scope.set(opening.module, all);
    if (!opening.open) continue;
    for (const item of all) {
      const label = nameOpened(opening, item.label);
      if (label !== undefined && !open.has(label)) open.set(label, { ...item, label });
    }
  }
  scope.set("", [...open.values()]);
  return scope;
}

void loadAgda().then(start);
