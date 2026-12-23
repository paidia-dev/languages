/**
 * The Rocq package's protocol half, between the host's messages and coq-lsp's: the browser's
 * worker gives it the server that runs in WebAssembly (worker.ts), the worker on a remote the
 * native one (remote.ts). It imports nothing of either.
 *
 * Documents are `playground:///…` for the host and files under `root` for coq-lsp.
 * `goals` asks coq-lsp for `proof/goals` where it is asked (the cursor, or where the
 * reader stepped to). `run` checks the whole document and answers with the messages of
 * its commands.
 *
 * Stepping (the framework's D95): `playground/step` moves the checked text a sentence on
 * or back, or to the last sentence before a place, by the sentences of `coq/getDocument`;
 * coq-lsp's `$/coq/fileProgress` is `playground/checking`; `playground/viewRange` is
 * coq-lsp's `coq/viewRange`; `playground/inspect` gives a name of the goals: a hypothesis
 * as the goal holds it, anything else as Rocq's `About` prints it, checked in a hidden
 * copy of the document up to where the goals were asked.
 */
import { ErrorCodes, METHOD, METHODS, type OutputDecl, PROTOCOL_VERSION } from "@paidia/protocol";
import {
  DIAGNOSTICS_EVERY,
  MOST_DIAGNOSTICS,
  type Newest,
  newest,
  sizeOf,
  TOO_LONG,
  within,
} from "../_remote/messages.ts";
import {
  type Diagnostic,
  definitionIn,
  GOALS_KIND,
  goalsItems,
  hypothesisNamed,
  parseGoalsId,
  parseTagId,
  plain,
  ROCQ_NAME,
  renderGoals,
  renderRun,
} from "./render.ts";
import { requirable, type SiteTheories, thereIs } from "./site.ts";
import { before, joinRanges, type Position, type Range, stepTarget } from "./steps.ts";

type Json = Record<string, unknown>;

export interface AdapterOptions {
  /** The host's JSON-RPC messages, as text both ways. */
  host: { post(message: string): void; listen(handler: (message: string) => void): void };
  /** coq-lsp's: text to it, text or the parsed message from it. */
  server: { post(message: string): void; listen(handler: (message: unknown) => void): void };
  /** The directory coq-lsp takes the documents to be in, as a `file:` URI that ends with `/`. */
  root: string;
  /** The outputs the package's manifest declares. */
  outputs: readonly OutputDecl[];
  /** What a document can require. */
  theories: SiteTheories;
}

const HOST = "playground:///";
/** A place in none of the documents (the library's files), as the framework's own tools name it. */
const OUTSIDE = "playground://outside/";
/** What this worker names at `initialize`: the methods of stepping it serves (D95). */
const FEATURES = ["inspect", "steps", "viewRange"];
const START: Position = { line: 0, character: 0 };
/** LSP's completion item kind. */
const MODULE = 9;

/** How often the host hears what is still being checked (ms). */
const CHECKING_EVERY = 100;

/**
 * How long coq-lsp is idle before nothing is left to check (ms): it is for a moment at each message
 * that comes while it checks.
 */
const SETTLED = 100;

const OPTIONS = {
  eager_diagnostics: true,
  show_coq_info_messages: true,
  show_notices_as_diagnostics: true,
  goal_after_tactic: true,
  messages_follow_goal: false,
  // More than a document has: at this many coq-lsp stops, and a request that waits is never answered.
  max_errors: 1_000_000,
  pp_type: 0,
};

interface Open {
  uri: string;
  version: number;
  text: string;
}

/** A request of the host's that runs. */
interface Running {
  /** The document it is about. */
  uri: string | undefined;
  /** The hidden copy that a run has the server check in its document's place. */
  copy?: string;
  /** Tells the host that the run has begun; gone once it did. */
  begins?: () => void;
  /** Ends it with `reason`, and the request it made of the server. */
  end(reason: Error): void;
  serverId?: number;
}

/** A request of ours that the server has not answered. */
interface Asked {
  answer(reply: Json): void;
  /** What it is about; nothing for those of `answerWaiting`. */
  about?: {
    uri: string | undefined;
    /** The place it asks about; none for the whole document (`coq/getDocument`). */
    place: Position | undefined;
    /** Asks the server the same again. */
    again(): void;
  };
}

/** The answer about a place that Rocq does not come to. */
const STOPPED = "Rocq stopped before this place, at an error that it cannot go on from.";

class Cancelled extends Error {
  constructor() {
    super("cancelled");
  }
}

class Rpc extends Error {
  readonly code: number;
  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

/** Rocq's message at a `Require` of what is not there. */
const NOT_FOUND = /^Cannot find a physical path bound to logical path/;

const isStopped = (error: unknown) => error instanceof Rpc && error.message === STOPPED;

/** The fields that name a document in the messages that coq-lsp takes and sends. */
const URI_KEYS = new Set(["uri", "targetUri", "rootUri"]);

/** Rewrites the URIs of a JSON value with `change`. */
function rewrite(value: unknown, change: (uri: string) => string, key = ""): unknown {
  if (typeof value === "string") return URI_KEYS.has(key) ? change(value) : value;
  if (Array.isArray(value)) return value.map((v) => rewrite(v, change));
  if (typeof value === "object" && value !== null)
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rewrite(v, change, k)]));
  return value;
}

/** The document that a request's `params` name. */
const documentOf = (params: unknown) =>
  (params as { textDocument?: { uri?: string } } | undefined)?.textDocument?.uri;

/**
 * How far coq-lsp's answer to `coq/getDocument` says it checked: "Yes", "Stopped" or "Failed", and
 * where that is.
 */
function completion(answer: Json): { status: unknown; end: Position } {
  const result = answer["result"] as
    | { completed?: { status?: unknown; range?: Range } }
    | undefined;
  const { status, range } = result?.completed ?? {};
  return { status: Array.isArray(status) ? status[0] : status, end: range?.end ?? START };
}

/** A fenced block of Markdown that holds `text` whatever its backticks. */
function fenced(text: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const fence = "`".repeat(longest + 1);
  return `${fence}\n${text}\n${fence}`;
}

/** Contents are at most 64 KiB (the protocol's limit); Rocq's answers are far shorter. */
const MOST_CONTENTS = 60_000;

/**
 * Whether a diagnostic is about the document. At a `Require` coq-lsp also notes each plugin it
 * loads, and warns of one it does not know (MathComp's Elpi) that it caches less of what it checks.
 * An error always is.
 */
const aboutDocument = (diagnostic: Json) =>
  (diagnostic["severity"] ?? 1) === 1 ||
  !/^(Serlib plugin: |\[Loading ML file )/.test(String(diagnostic["message"]));

/**
 * Starts the adapter between the host and coq-lsp; it runs until either side ends. `idle` says
 * whether the server has nothing left to check.
 */
export function adapt({ host, server, root, outputs, theories }: AdapterOptions): {
  idle(): boolean;
} {
  // A document is `playground:///<id>/<name>.v` for the host. coq-lsp takes the file's
  // name for the module's, which must be an identifier (a document that is not one
  // never checks): `<root><identifier>.v` for the server, one per host document.
  const toServerUri = new Map<string, string>();
  const toHostUri = new Map<string, string>();
  function serverUri(uri: string): string {
    let known = toServerUri.get(uri);
    if (known === undefined) {
      const name = uri.slice(uri.lastIndexOf("/") + 1).replace(/\.[^.]*$/, "");
      let module = name.replace(/[^A-Za-z0-9_]/g, "_");
      if (!/^[A-Za-z]/.test(module)) module = `M${module}`;
      for (let n = 2; toHostUri.has(`${root}${module}.v`); n++) module = `${module}_${n}`;
      known = `${root}${module}.v`;
      toServerUri.set(uri, known);
      toHostUri.set(known, uri);
    }
    return known;
  }
  const uriToServer = (s: string) => (s.startsWith(HOST) ? serverUri(s) : s);
  const uriToHost = (s: string) => (s.startsWith("file:") ? (toHostUri.get(s) ?? OUTSIDE) : s);

  const documents = new Map<string, Open>();
  /** The latest diagnostics coq-lsp published for each document, with their version. */
  const diagnostics = new Map<string, { version: number; list: Json[] }>();
  /** Whether the server has nothing left to check (`$/coq/serverStatus`). */
  let idle = true;
  let settling: ReturnType<typeof setTimeout> | undefined;
  /**
   * coq-lsp's options, and whether it says all of a document's diagnostics again after each
   * sentence. When there are more than the host is sent, it says them only at the end of the check
   * (4 MB each time after a `Search nat.` with MathComp loaded), until the host sends a new text.
   */
  let options: Json = OPTIONS;
  let eager = true;
  /** What the host named at `initialize`: its features, and the item kinds it shows. */
  let hostFeatures: readonly string[] = [];
  let hostKinds: readonly string[] = [];
  /** The host's documents the last `playground/checking` said are still being checked. */
  const busy = new Set<string>();
  /**
   * What the host is told of each of its documents as coq-lsp checks it. coq-lsp says all of it
   * again after each sentence; the host hears the newest a few times a second, and the last
   * diagnostics before "nothing is left to check".
   */
  const news = new Map<string, { diagnostics: Newest<Json>; checking: Newest<Json> }>();

  // Requests we made of the server (negative ids, so the host's never clash), by id; and host requests we are running.
  const mine = new Map<number, Asked>();
  const running = new Map<number | string, Running>();
  /** The host's requests that the server answers itself, each with the document it is about. */
  const passed = new Map<number | string, string | undefined>();
  let counter = 0;
  let initializeId: number | string | undefined;

  const send = (message: Json) => host.post(JSON.stringify({ jsonrpc: "2.0", ...message }));
  const toServer = (message: Json) => server.post(JSON.stringify(rewrite(message, uriToServer)));

  function newsOf(uri: string) {
    let known = news.get(uri);
    if (!known) {
      known = {
        diagnostics: newest(DIAGNOSTICS_EVERY, (params) =>
          send({
            method: "textDocument/publishDiagnostics",
            params: {
              ...params,
              diagnostics: within(params["diagnostics"] as Diagnostic[], MOST_DIAGNOSTICS),
            },
          }),
        ),
        checking: newest(CHECKING_EVERY, (params) =>
          send({ method: METHOD.checking.name, params }),
        ),
      };
      news.set(uri, known);
    }
    return known;
  }

  /** Tells coq-lsp whether to say diagnostics after each sentence, or at the end of the check. */
  function sayEagerly(wanted: boolean): void {
    if (wanted === eager) return;
    eager = wanted;
    toServer({
      jsonrpc: "2.0",
      method: "workspace/didChangeConfiguration",
      params: { settings: { ...options, eager_diagnostics: wanted } },
    });
  }

  // --- coq-lsp's messages ----------------------------------------------------

  function ask(method: string, params: unknown): { id: number; reply: Promise<Json> } {
    const id = -++counter;
    const reply = new Promise<Json>((answer) =>
      mine.set(id, {
        answer,
        about: {
          uri: documentOf(params),
          place: (params as { position?: Position }).position,
          again: () => void ask(method, params).reply.then(answer),
        },
      }),
    );
    toServer({ jsonrpc: "2.0", id, method, params });
    return { id, reply };
  }

  /**
   * Answers what waits for a check that ended early. When Rocq fails with an anomaly (a stack
   * overflow, for one) coq-lsp checks no further, and leaves what waits without an answer. Asked
   * for the document anew, it says how far it came. That is the answer for a run. A place that it
   * came to is asked about again, which it answers at once; for one further on there is no answer.
   */
  function answerWaiting(): void {
    for (const uri of new Set([...mine.values()].map((asked) => asked.about?.uri))) {
      if (uri === undefined) continue;
      const id = -++counter;
      const answer = (reply: Json) => {
        const { status, end } = completion(reply);
        if (status !== "Failed") return;
        const error = { code: ErrorCodes.RequestFailed, message: STOPPED };
        for (const [waiting, { about, answer }] of mine) {
          // The ids fall. What was asked after this one may be about another text.
          if (about?.uri !== uri || waiting < id) continue;
          mine.delete(waiting);
          if (!about.place) answer(reply);
          else if (before(end, about.place)) answer({ error });
          else about.again();
        }
      };
      mine.set(id, { answer });
      const params = { textDocument: { uri } };
      toServer({ jsonrpc: "2.0", id, method: "coq/getDocument", params });
    }
  }

  /**
   * coq-lsp is at the document `uri`, so the runs that ask about it have begun. It checks one
   * document after the other, and until then they wait for another one's check.
   */
  function begin(uri: string): void {
    for (const run of running.values()) {
      if ((run.copy ?? run.uri) !== uri) continue;
      run.begins?.();
      delete run.begins;
    }
  }

  server.listen((said) => {
    let raw = said;
    if (typeof said === "string")
      try {
        raw = JSON.parse(said);
      } catch {
        return;
      }
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return;
    const message = rewrite(raw, uriToHost) as Json;
    if (message["jsonrpc"] !== "2.0") return;
    const id = message["id"];
    const method = message["method"];
    if (typeof method !== "string") {
      // A response. That to a request which ended meanwhile is dropped.
      if (typeof id === "number" && id < 0) {
        mine.get(id)?.answer(message);
        mine.delete(id);
        return;
      }
      if (!passed.delete(id as number | string)) return;
      if (id === initializeId && message["result"]) {
        const result = message["result"] as { capabilities?: Json };
        result.capabilities = {
          ...result.capabilities,
          experimental: {
            playground: { version: PROTOCOL_VERSION, outputs, features: FEATURES },
          },
        };
      }
      host.post(JSON.stringify(message));
      return;
    }
    const params = message["params"] as Json | undefined;
    if (method === "textDocument/publishDiagnostics" && params) {
      const uri = params["uri"] as string;
      begin(uri);
      const version = (params["version"] as number | undefined) ?? 0;
      // A closed copy has no name left: nothing waits for its last word.
      const list = ((params["diagnostics"] as Json[]) ?? []).filter(aboutDocument);
      for (const d of list) {
        const text = plain(String(d["message"]));
        d["message"] = NOT_FOUND.test(text) ? `${text.trimEnd()}\n${thereIs(theories)}` : text;
      }
      if (
        sizeOf(list as unknown as Diagnostic[]) > MOST_DIAGNOSTICS ||
        list.some((d) => d["code"] === TOO_LONG)
      )
        sayEagerly(false);
      if (uri !== OUTSIDE) diagnostics.set(uri, { version, list });
      // The host hears of its own documents, never of a hidden copy.
      if (documents.has(uri)) newsOf(uri).diagnostics.push({ ...params, diagnostics: list });
      return;
    } else if (method === "$/coq/fileProgress" && params) {
      const document = params["textDocument"] as { uri: string; version?: number };
      begin(document.uri);
      const processing = (params["processing"] as { range: Range }[] | undefined) ?? [];
      checking(
        document.uri,
        document.version,
        processing.map((p) => p.range),
      );
      return;
    } else if (method === "$/coq/serverStatus" && params) {
      idle = params["status"] === "Idle";
      clearTimeout(settling);
      if (idle)
        settling = setTimeout(() => {
          for (const uri of [...busy]) checking(uri, documents.get(uri)?.version, []);
          answerWaiting();
        }, SETTLED);
      return;
    }
    // A request from the server (`window/workDoneProgress/create` …): not answered by the host.
    if (id !== undefined) {
      toServer({ jsonrpc: "2.0", id, result: null });
      return;
    }
    host.post(JSON.stringify(message));
  });

  /**
   * Tells the host what of one of its documents is still being checked (`playground/checking`),
   * if it named the feature: never of a hidden copy, and "nothing" only after "something" and
   * after its last diagnostics.
   */
  function checking(uri: string, version: number | undefined, ranges: Range[]): void {
    if (!hostFeatures.includes("checking") || !documents.has(uri)) return;
    const left = ranges.length > 0;
    if (left) busy.add(uri);
    else if (!busy.delete(uri)) return;
    const told = newsOf(uri);
    told.checking.push({
      textDocument: { uri, ...(version === undefined ? {} : { version }) },
      ranges: joinRanges(ranges),
    });
    if (left) return;
    told.diagnostics.flush();
    told.checking.flush();
  }

  // --- The host's messages ---------------------------------------------------

  host.listen((raw) => {
    let message: Json;
    try {
      message = JSON.parse(raw) as Json;
    } catch {
      return;
    }
    const method = message["method"];
    const id = message["id"] as number | string | undefined;
    const params = message["params"] as Json | undefined;
    if (typeof method !== "string") {
      // A response to a request the server made: we answered it ourselves.
      return;
    }
    switch (method) {
      case "initialize": {
        initializeId = id;
        if (id !== undefined) passed.set(id, undefined);
        const init = (params ?? {}) as Json;
        options = { ...OPTIONS, ...(init["initializationOptions"] as Json) };
        const page = (
          init["capabilities"] as
            | { experimental?: { playground?: { features?: unknown; kinds?: unknown } } }
            | undefined
        )?.experimental?.playground;
        const strings = (value: unknown) =>
          Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
        hostFeatures = strings(page?.features);
        hostKinds = strings(page?.kinds);
        toServer({
          ...message,
          params: {
            ...init,
            // Its workspace, by whose `_CoqProject` it knows what else can be required.
            rootUri: root.slice(0, -1),
            workspaceFolders: [{ uri: root.slice(0, -1), name: "playground" }],
            initializationOptions: options,
          },
        });
        return;
      }
      case "textDocument/didOpen": {
        const td = (params as { textDocument: Open }).textDocument;
        documents.set(td.uri, { uri: td.uri, version: td.version, text: td.text });
        sayEagerly(true);
        // The host's language is the package's id, which a site may choose; coq-lsp reads a
        // document's format from it.
        toServer({ ...message, params: { textDocument: { ...td, languageId: "rocq" } } });
        return;
      }
      case "textDocument/didChange": {
        const p = params as {
          textDocument: { uri: string; version: number };
          contentChanges: { text: string }[];
        };
        const text = p.contentChanges.at(-1)?.text;
        outdated(p.textDocument.uri, "the document changed");
        sayEagerly(true);
        if (text !== undefined)
          documents.set(p.textDocument.uri, {
            uri: p.textDocument.uri,
            version: p.textDocument.version,
            text,
          });
        break;
      }
      case "textDocument/didClose": {
        const uri = (params as { textDocument: { uri: string } }).textDocument.uri;
        outdated(uri, "the document was closed");
        documents.delete(uri);
        diagnostics.delete(uri);
        busy.delete(uri);
        news.get(uri)?.diagnostics.stop();
        news.get(uri)?.checking.stop();
        news.delete(uri);
        break;
      }
      case METHOD.viewRange.name: {
        const p = params as { textDocument: { uri: string }; range: Range };
        const doc = documents.get(p.textDocument.uri);
        if (doc)
          toServer({
            jsonrpc: "2.0",
            method: "coq/viewRange",
            params: { textDocument: { uri: doc.uri, version: doc.version }, range: p.range },
          });
        return;
      }
      case "$/cancelRequest": {
        const target = running.get((params as { id: number | string }).id);
        if (target) {
          target.end(new Cancelled());
          return;
        }
        break;
      }
      case "textDocument/completion": {
        // coq-lsp completes the names of the document; those to require are given here.
        const names = required(params as { textDocument: { uri: string }; position: Position });
        if (names) send({ id: id as number | string, result: names });
        else void afterChecking(message);
        return;
      }
      case "textDocument/hover":
      case "textDocument/definition":
        void afterChecking(message);
        return;
      case METHODS.produce:
      case METHODS.action:
      case METHODS.reset:
      case METHODS.release:
      case METHOD.step.name:
      case METHOD.inspect.name:
        void playground(method, id, params ?? {});
        return;
      case "exit":
        return;
    }
    pass(message);
  });

  /** The completion of what the site added at a place in a `Require`. */
  function required(params: { textDocument: { uri: string }; position: Position }) {
    const doc = documents.get(params.textDocument.uri);
    if (!doc) return undefined;
    const { line, character } = params.position;
    const above = doc.text.split("\n", line);
    const offset = above.reduce((sum, text) => sum + text.length + 1, 0) + character;
    const found = requirable(doc.text, offset, theories);
    if (!found || found.names.length === 0) return undefined;
    const start = { line, character: character - found.typed.length };
    return found.names.map((name) => ({
      label: name,
      kind: MODULE,
      // The name's dots are part of it.
      textEdit: { range: { start, end: params.position }, newText: name },
    }));
  }

  /** Gives the server one of the host's messages as it is. */
  function pass(message: Json): void {
    const id = message["id"] as number | string | undefined;
    if (id !== undefined) passed.set(id, documentOf(message["params"]));
    toServer(message);
  }

  /** Registers host request `id`, about the document `uri`, as running. */
  function track(
    id: number | string,
    uri: string | undefined,
  ): { signal: AbortSignal; entry: Running } {
    const controller = new AbortController();
    const entry: Running = {
      uri,
      end: (reason) => {
        if (entry.serverId !== undefined)
          toServer({ jsonrpc: "2.0", method: "$/cancelRequest", params: { id: entry.serverId } });
        controller.abort(reason);
      },
    };
    running.set(id, entry);
    return { signal: controller.signal, entry };
  }

  /**
   * Answers every waiting request about `uri`, whose text is not what it was asked about any more.
   * coq-lsp does not: it forgets the requests about a document that is closed, and a run's hidden
   * copy is another document to it.
   */
  function outdated(uri: string, message: string): void {
    const reason = new Rpc(ErrorCodes.ContentModified, message);
    for (const entry of running.values()) if (entry.uri === uri) entry.end(reason);
    for (const [id, about] of passed)
      if (about === uri) {
        passed.delete(id);
        failed(id, reason);
      }
  }

  /**
   * Forwards a request about a position once the server has checked up to it.
   * coq-lsp answers such a request at once or not at all ("Document is not
   * ready"), since an editor asks after the check; a host may ask at once.
   * Asking for the goals first makes the server check up to the position; if it cannot say them,
   * the request goes to it all the same, unless it never comes there.
   */
  async function afterChecking(message: Json): Promise<void> {
    const id = message["id"] as number | string;
    const params = message["params"] as {
      textDocument: { uri: string };
      position: { line: number; character: number };
    };
    const doc = documents.get(params.textDocument.uri);
    if (!doc) {
      pass(message);
      return;
    }
    const { signal, entry } = track(id, doc.uri);
    try {
      const request = ask("proof/goals", {
        textDocument: { uri: doc.uri, version: doc.version },
        position: params.position,
        pp_format: "Str",
      });
      entry.serverId = request.id;
      await reply(request, signal);
    } catch (error) {
      if (signal.aborted || isStopped(error)) {
        failed(id, error);
        return;
      }
    } finally {
      running.delete(id);
    }
    pass(message);
  }

  /** Answers the host's request `id` with an error. */
  function failed(id: number | string, error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    const code =
      error instanceof Cancelled
        ? ErrorCodes.RequestCancelled
        : error instanceof Rpc
          ? error.code
          : ErrorCodes.InternalError;
    send({ id, error: { code, message } });
  }

  // --- playground/* ----------------------------------------------------------

  async function playground(method: string, id: number | string | undefined, params: Json) {
    if (method === METHODS.release) return;
    if (id === undefined) return;
    if (method === METHODS.reset) {
      send({ id, result: null });
      return;
    }
    const { signal, entry } = track(id, documentOf(params));
    if (method === METHODS.produce)
      entry.begins = () => send({ method: METHOD.items.name, params: { request: id, items: [] } });
    try {
      send({ id, result: await answer(method, params, entry, signal) });
    } catch (error) {
      failed(id, signal.aborted ? signal.reason : error);
    } finally {
      running.delete(id);
    }
  }

  /** The answer to one of the host's `playground/*` requests about an open document. */
  async function answer(
    method: string,
    params: Json,
    entry: Running,
    signal: AbortSignal,
  ): Promise<unknown> {
    if (method !== METHODS.produce && method !== METHOD.step.name && method !== METHOD.inspect.name)
      throw new Rpc(ErrorCodes.MethodNotFound, `unknown ${method}`);
    const uri = (params["textDocument"] as { uri: string }).uri;
    const doc = documents.get(uri);
    if (!doc) throw new Rpc(ErrorCodes.InvalidParams, `no open document ${uri}`);
    if (method === METHOD.step.name)
      return {
        position: await step(
          doc,
          params["from"] as Position | undefined,
          params["to"] as "next" | "previous" | Position,
          entry,
          signal,
        ),
      };
    if (method === METHOD.inspect.name)
      return inspect(doc, String(params["item"]), String(params["tag"]), entry, signal);
    const output = params["output"];
    if (output === "goals") {
      const range = params["range"] as { start: Position } | undefined;
      const position = range?.start ?? START;
      // A host that shows the goals kind gets printer trees, whose tags mark the names.
      const tagged = hostKinds.includes(GOALS_KIND);
      const reply = await call(
        "proof/goals",
        {
          textDocument: { uri: doc.uri, version: doc.version },
          position,
          pp_format: tagged ? "Pp" : "Str",
          compact: false,
        },
        entry,
        signal,
      );
      return tagged ? goalsItems(reply, position) : renderGoals(reply);
    }
    if (output === "run")
      return check(
        doc,
        (params["context"] as { text: string; role: string }[] | undefined) ?? [],
        entry,
        signal,
      );
    throw new Rpc(ErrorCodes.InvalidParams, `no output ${String(output)}`);
  }

  /**
   * The answer to a request of ours, unless the host's request ends first (`signal`). An error of
   * coq-lsp's rejects.
   */
  function reply(
    request: { id: number; reply: Promise<Json> },
    signal: AbortSignal,
  ): Promise<Json> {
    return new Promise((resolve, reject) => {
      signal.addEventListener(
        "abort",
        () => {
          mine.delete(request.id);
          reject(signal.reason);
        },
        { once: true },
      );
      void request.reply.then((answer) => {
        const failure = answer["error"] as { code?: number; message?: string } | undefined;
        if (!failure) resolve(answer);
        else
          reject(
            new Rpc(failure.code ?? ErrorCodes.InternalError, failure.message ?? "coq-lsp failed"),
          );
      });
    });
  }

  /** Asks the server, as part of the host's request `entry`: its end is this one's. */
  async function call(
    method: string,
    params: unknown,
    entry: Running,
    signal: AbortSignal,
  ): Promise<Json> {
    signal.throwIfAborted();
    const request = ask(method, params);
    entry.serverId = request.id;
    try {
      return await reply(request, signal);
    } finally {
      delete entry.serverId;
    }
  }

  /** The sentences coq-lsp has checked in a document, and whether these are all it will check. */
  async function sentences(
    doc: Open,
    entry: Running,
    signal: AbortSignal,
  ): Promise<{ ranges: Range[]; complete: boolean }> {
    const answer = await call(
      "coq/getDocument",
      { textDocument: { uri: doc.uri, version: doc.version } },
      entry,
      signal,
    );
    const result = (answer["result"] ?? {}) as { spans?: { range: Range }[] };
    return {
      ranges: (result.spans ?? []).map((s) => s.range),
      complete: ["Yes", "Failed"].includes(String(completion(answer).status)),
    };
  }

  /**
   * Where the checked text ends after a step: by the sentences coq-lsp has checked, once it has
   * checked as far as the step needs (to a place: up to it; on: one sentence past `from`).
   */
  async function step(
    doc: Open,
    from: Position | undefined,
    to: "next" | "previous" | Position,
    entry: Running,
    signal: AbortSignal,
  ): Promise<Position> {
    const textDocument = { uri: doc.uri, version: doc.version };
    // Where Rocq stopped before the place, the step goes as far as it came.
    const upTo = (position: Position) =>
      call("proof/goals", { textDocument, position, pp_format: "Str" }, entry, signal).catch(
        (error: unknown) => {
          if (!isStopped(error)) throw error;
        },
      );
    if (typeof to === "object") await upTo(to);
    let known = await sentences(doc, entry, signal);
    const at = from ?? START;
    if (to === "next" && !known.complete && !before(at, stepTarget(known.ranges, from, to))) {
      // The next sentence is not checked yet: check the document to its end.
      const lines = doc.text.split("\n");
      await upTo({ line: lines.length - 1, character: (lines.at(-1) ?? "").length });
      known = await sentences(doc, entry, signal);
    }
    return stepTarget(known.ranges, from, to);
  }

  /**
   * A name of the goals: a hypothesis of its goal as the goal holds it; anything else as
   * `About` prints it, checked in a hidden copy of the document up to the last sentence that
   * ends where the goals were asked, with where the document defines it.
   */
  async function inspect(
    doc: Open,
    item: string,
    tag: string,
    entry: Running,
    signal: AbortSignal,
  ): Promise<{ contents: string; definition?: Range }> {
    const at = parseGoalsId(item);
    const named = parseTagId(tag);
    // Only a name goes into the command: a tag's id is the page's to send.
    if (!at || !named || !ROCQ_NAME.test(named.name)) return { contents: "" };
    const goals = await call(
      "proof/goals",
      { textDocument: { uri: doc.uri, version: doc.version }, position: at, pp_format: "Str" },
      entry,
      signal,
    );
    const local = hypothesisNamed(goals, named.goal, named.name);
    if (local !== undefined) return { contents: `${fenced(local)}\n\nA hypothesis of this goal.` };

    const { ranges } = await sentences(doc, entry, signal);
    const end = stepTarget(ranges, undefined, at);
    const lines = doc.text.split("\n");
    const kept = [...lines.slice(0, end.line), (lines[end.line] ?? "").slice(0, end.character)];
    const line = kept.length;
    const text = `${kept.join("\n")}\nAbout ${named.name}.\n`;
    return hidden(doc, text, async (copy) => {
      const said = (await checked(copy, entry, signal)).filter((d) => d.range.start.line >= line);
      const about = said.filter((d) => d.severity === 3).map((d) => d.message.trimEnd());
      if (about.length === 0 || said.some((d) => (d.severity ?? 1) === 1)) return { contents: "" };
      const contents = fenced(about.join("\n\n").slice(0, MOST_CONTENTS));
      const found = await call(
        "textDocument/definition",
        { textDocument: { uri: copy.uri }, position: { line, character: "About ".length } },
        entry,
        signal,
      ).catch((error: unknown): Json => {
        if (signal.aborted) throw error;
        // coq-lsp fails for a library's name where its `.glob` files are not (the browser's).
        return {};
      });
      // The copy's lines before `About` are the document's own.
      const definition = definitionIn(found, copy.uri, line);
      return definition ? { contents, definition } : { contents };
    });
  }

  let runs = 0;

  /**
   * Opens a hidden document beside `doc` with `text`, gives it to `use`, and closes it: the
   * server checks it as its own, and the host never hears of it.
   */
  async function hidden<T>(doc: Open, text: string, use: (copy: Open) => Promise<T>): Promise<T> {
    const directory = doc.uri.slice(0, doc.uri.lastIndexOf("/") + 1);
    const copy: Open = { uri: `${directory}run${++runs}.v`, version: 1, text };
    toServer({
      jsonrpc: "2.0",
      method: "textDocument/didOpen",
      params: { textDocument: { uri: copy.uri, languageId: "rocq", version: 1, text } },
    });
    try {
      return await use(copy);
    } finally {
      toServer({
        jsonrpc: "2.0",
        method: "textDocument/didClose",
        params: { textDocument: { uri: copy.uri } },
      });
      diagnostics.delete(copy.uri);
      // The copy's name for the server is free again.
      const server = toServerUri.get(copy.uri);
      toServerUri.delete(copy.uri);
      if (server !== undefined) toHostUri.delete(server);
    }
  }

  /** Checks `target` to its end and gives the diagnostics the server published for it. */
  async function checked(target: Open, entry: Running, signal: AbortSignal): Promise<Diagnostic[]> {
    // coq-lsp answers for a whole document once it checked it all, and only after it published
    // the last of its diagnostics.
    await sentences(target, entry, signal);
    const published = diagnostics.get(target.uri);
    const list = published && published.version >= target.version ? published.list : [];
    return list as unknown as Diagnostic[];
  }

  /**
   * Checks the whole document and gives what its commands printed. With hidden
   * files (`context`) the server checks a copy of prelude, setup, the document
   * and tests in one, and the results are mapped back to the document's lines.
   */
  async function check(
    doc: Open,
    context: { text: string; role: string }[],
    entry: Running,
    signal: AbortSignal,
  ): Promise<{ status: "ok" | "error"; items: unknown[] }> {
    const leading = context.filter((c) => c.role !== "tests").map((c) => c.text);
    const trailing = context.filter((c) => c.role === "tests").map((c) => c.text);
    const lines = doc.text.split("\n").length;
    if (leading.length === 0 && trailing.length === 0)
      return renderRun(await checked(doc, entry, signal), 0, lines);
    const head = leading.length > 0 ? `${leading.join("\n")}\n` : "";
    const offset = head === "" ? 0 : head.split("\n").length - 1;
    const text = head + doc.text + (trailing.length > 0 ? `\n${trailing.join("\n")}` : "");
    return hidden(doc, text, async (copy) => {
      entry.copy = copy.uri;
      return renderRun(await checked(copy, entry, signal), offset, lines);
    });
  }

  return { idle: () => idle };
}
