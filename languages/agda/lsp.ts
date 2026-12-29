/**
 * The language-server worker of the Agda package: diagnostics, hover, completion,
 * the names' colours, definitions and references. Agda has no server that needs no blocking stdin (the Agda
 * Language Server reads stdin like Agda's own interaction mode, which here
 * would need SharedArrayBuffer: the framework's docs/plan.md D7), so this is a small one
 * around Agda itself. A check loads the document in Agda (./load.ts) and, if it
 * loads, asks for all that the editor may want of it: the names in scope with
 * their types and the goals' contexts (docs/plan.md L81), as they are written.
 * Everything answers from that check until the text changes, but for completion, which
 * offers the names in scope at the last load that worked. A classic
 * worker (a module worker made from a blob: URL does not start in Chromium
 * inside the frame's opaque origin).
 *
 * An Agda that stays (./staying.ts) gives the diagnostics before it is asked the
 * rest, and gives up a text once a newer one came. Any other holds the worker until
 * it has answered everything, so there the questions have a limited time.
 * A keystroke sends a change: diagnostics wait for the end of typing
 * (`diagnoseAfter`), so that it queues no check per key.
 */
import { ErrorCodes } from "@paidia/protocol";
import { RpcError, serve } from "@paidia/worker";
import type { CompletionItem, TextDocument } from "@paidia/worker";
import { CONTENT, libraryPath, libraryUri } from "../library-text.ts";
import { contains, diagnosticsOf, stoppedDiagnostic } from "./convert.ts";
import { commands, documentPath, LIBRARIES } from "./commands.ts";
import { type Run, textOf } from "./engine.ts";
import {
  boundAt,
  type Name,
  namesOf,
  nameUnder,
  sameAs,
  TOKEN_TYPES,
  tokens,
} from "./highlighting.ts";
import { type Agda, loadAgda, run } from "./load.ts";
import { KEYWORDS, nameAt, nameOpened, namesIn, openings, unlisted } from "./names.ts";
import type { Goal, GoalContext, Response } from "./messages.ts";

/** How long the questions may take where the diagnostics wait for them, by the load's time (ms). */
const LIMIT = (load: number) => Math.max(500, load / 4);

/**
 * How long a check may take that another waits behind (ms). The host restarts the worker if a hover has
 * no answer for 60 s. Behind a text without an end it waits this long, and then for its own document's
 * check, which takes up to 30 s on a slow phone if it is the first to read the library.
 */
const PATIENCE = 20_000;

/** What the editor may want of a text that loads. */
interface Known {
  /** The type of each name in scope, by the name as the document writes it. */
  types: Map<string, string>;
  goals: { goal: Goal; context: GoalContext | undefined }[];
}

interface Check {
  text: string;
  /** Aborted once a newer text of the document came. */
  stop: AbortController;
  /** What Agda says of the text itself, or why it says nothing. */
  loaded: Promise<Response | string>;
  known: Promise<Known>;
  ran: Promise<Run>;
}

/** Why a check has no answer: `serve()` publishes nothing then. */
const gone = () => new RpcError(ErrorCodes.RequestCancelled, "a newer text of the document came");

/** The names in scope: without a module's name before them (under ""), and after each module's. */
type Scope = Map<string, CompletionItem[]>;

/** An operator is declared as `_+_`. */
const candidates = (name: string): string[] =>
  /^[\p{L}\p{N}_'-]/u.test(name) ? [name] : [name, `_${name}_`];

function start(agda: Agda) {
  const checks = new Map<string, Check>();
  const scopes = new Map<string, Scope>();

  /** The check of the document as it stands; one of the same text is not made again. */
  function check({ uri, text }: TextDocument, signal?: AbortSignal): Check {
    let it = checks.get(uri);
    if (it?.text !== text) {
      it?.stop.abort(gone());
      const now = load(uri, text);
      it = now;
      checks.set(uri, now);
      // Its text is gone, or the library did not come: the next request tries again.
      const forget = () => {
        if (checks.get(uri) === now) checks.delete(uri);
      };
      const { signal } = now.stop;
      signal.addEventListener("abort", forget);
      now.known.then(() => signal.removeEventListener("abort", forget), forget);
    }
    const { stop } = it;
    signal?.addEventListener("abort", () => stop.abort(gone()));
    return it;
  }

  function load(uri: string, text: string): Check {
    const stop = new AbortController();
    const { signal } = stop;
    // What completion offers comes from the last text that loaded: Agda is let finish with that.
    const agdaStops = new AbortController();
    let naming = false;
    signal.addEventListener("abort", () => {
      if (!naming) agdaStops.abort(signal.reason);
    });
    const opened = openings(text);
    const contents = new Map<string, Response["contents"]>();
    const known: Known = { types: new Map(), goals: [] };
    let say: (answer: Response) => void = () => {};
    const said = new Promise<Response>((resolve) => {
      say = resolve;
    });

    const questions = function* (file: string): Generator<string, void, Response> {
      const answer = yield commands.loadNames(file);
      say(answer);
      known.goals = answer.goals.map((goal) => ({ goal, context: undefined }));
      naming = true;
      for (const module of new Set(["", ...opened.map((o) => o.module)]))
        contents.set(module, (yield commands.contents(file, module)).contents);
      naming = false;
      if (signal.aborted) return;
      for (const it of known.goals) {
        it.context = (yield commands.goalContext(file, it.goal.id, "AsIs")).context;
      }
      for (const name of unlisted(text).flatMap(candidates)) {
        const { inferred } = yield commands.infer(file, name, "AsIs");
        if (inferred !== undefined) known.types.set(name, inferred);
      }
    };
    /** Keeps the names in scope, of which there are none after a load that failed. */
    const keep = () => {
      if (contents.get("") === undefined) return;
      const scope = scopeOf(contents, opened);
      scopes.set(uri, scope);
      for (const [module, items] of scope)
        for (const { label, detail } of items)
          if (detail !== undefined)
            known.types.set(module === "" ? label : `${module}.${label}`, detail);
    };
    const ran = run(agda, text, questions, agdaStops.signal, LIMIT).finally(keep);
    const loaded = Promise.race<Response | string>([
      said,
      // Agda ended, or gave up, before it answered.
      ran.then<Response | string>(({ responses, crash }) =>
        responses.length > 0 ? said : (crash ?? "no answer"),
      ),
    ]);
    // A hover may ask for the check, and leave the diagnostics to nobody.
    loaded.catch(() => {});
    return { text, stop, loaded, known: ran.then(() => known), ran };
  }

  /** The names of a text; none if Agda does not know what they all mean. */
  const names = async (document: TextDocument): Promise<Name[]> => {
    const loaded = await check(document).loaded;
    return typeof loaded === "string" ? [] : namesOf(document.text, loaded.highlighting);
  };
  /** The files of the libraries that a definition led to, by the path that the page has for them. */
  const files = new Map<string, string>();

  serve({
    name: "agda",
    version: "2.9.0",
    capabilities: {
      completionProvider: { triggerCharacters: ["."] },
      definitionProvider: true,
      referencesProvider: true,
      semanticTokensProvider: {
        legend: { tokenTypes: TOKEN_TYPES, tokenModifiers: [] },
        full: true,
      },
      workspace: { textDocumentContent: { schemes: ["playground"] } },
    },
    diagnoseAfter: 250,
    diagnose: async (document, signal) => {
      const loaded = await check(document, signal).loaded;
      return typeof loaded === "string"
        ? [stoppedDiagnostic(loaded)]
        : diagnosticsOf(document.text, loaded);
    },

    hover: async (document, position) => {
      const line = document.text.split("\n")[position.line] ?? "";
      const name = nameAt(line, position.character);
      if (name === "") return null;
      const { types, goals } = await check(document).known;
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

    requests: {
      // Without an answer the editor keeps the colours it has: most texts on the way to one that loads have no names.
      "textDocument/semanticTokens/full": async (_params, _signal, document) => {
        const data = tokens(await names(document));
        return data.length === 0 ? null : { data };
      },
      "textDocument/definition": async ({ position }, _signal, document) => {
        const bound = nameUnder(await names(document), position)?.bound;
        if (bound === undefined) return null;
        if (bound.file === documentPath(document.text).path)
          return { uri: document.uri, range: boundAt(document.text, bound.at) };
        const { root } = await check(document).ran;
        const uri = libraryUri(bound.file.replace(LIBRARIES, "/"), "/");
        const text = textOf(root, bound.file);
        if (uri === undefined || text === undefined) return null;
        files.set(libraryPath(uri) ?? "", text);
        return { uri, range: boundAt(text, bound.at) };
      },
      "textDocument/references": async ({ position, context }, _signal, document) => {
        const all = await names(document);
        const name = nameUnder(all, position);
        if (name === undefined) return null;
        const { path } = documentPath(document.text);
        return sameAs(name, all, path, context.includeDeclaration).map(({ range }) => ({
          uri: document.uri,
          range,
        }));
      },
      [CONTENT]: ({ uri }) => {
        const text = files.get(libraryPath(uri) ?? "");
        return text === undefined ? null : { text };
      },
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

void loadAgda(PATIENCE, true).then(start);
