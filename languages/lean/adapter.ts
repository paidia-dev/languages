/**
 * The Lean package's worker: Lean's own language server (`lake serve`, its watchdog and a
 * file worker per document) behind the host's JSON-RPC messages. The same code serves every
 * way Lean runs: `remote.ts` gives it the server as a child process on a remote the site
 * operates (the framework's D71, D99), and a browser build would give it the server's
 * standard input and output in WebAssembly. It imports nothing of Node.
 *
 * - **LSP passes through.** Every request the editor asks goes to Lean, which offers them at
 *   `initialize`; the editor asks only what is offered. The worker adds the playground
 *   capability (its outputs and features) and asks for whole-document changes, which Lean
 *   takes as well as incremental ones.
 * - **Documents.** The host's `playground:///<id>/<name>.lean` is `file://<root><Name>.lean`
 *   for Lean, one per host document; LSP's URI fields are rewritten both ways, and a place
 *   outside them (a library's source) reaches the host as `playground://outside/`, as the
 *   framework's `worker lsp` bridge does (D99).
 * - **What Lean still checks** (`$/lean/fileProgress`) is `playground/checking`, for a host
 *   that named the feature (the manifest declares it in `remote.features`), of its own
 *   documents only. Any other host gets an empty list of diagnostics only once Lean finished
 *   checking its version.
 * - **Lean's RPC** as its infoview uses it (vscode-lean4, lean4web): one session per document,
 *   kept alive every 10 seconds while the document is open, connected again when Lean says so
 *   (a restarted file worker); the references an answer holds are released when the host
 *   releases the item that carries them (`playground/release`).
 * - **Goals** (`goals`, following the cursor): `Lean.Widget.getInteractiveGoals` and
 *   `getInteractiveTermGoal`, as the goals kind with each subexpression a tag; any other host
 *   gets `$/lean/plainGoal`'s text.
 * - **A tag's detail** (`playground/inspect`): the tag's reference, kept with its item, to
 *   `InteractiveDiagnostics.infoToInteractive` for its type and docstring and to
 *   `getGoToLocation` for where the document defines it. A tag whose session Lean forgot is
 *   found by asking for the goals again where the item says.
 * - **Run** (`run`): the document's messages once Lean has checked it
 *   (`textDocument/waitForDiagnostics`). A document that defines `main`, and a run with tests,
 *   is checked again as a hidden copy with what follows it (run.ts), so that the host never
 *   hears of it.
 * - Lean's own requests to its client (watching files) are answered here, with nothing.
 */
import { ErrorCodes, METHOD, METHODS, PROTOCOL_VERSION } from "@paidia/protocol";
import { available, type Library } from "../libraries.ts";
import {
  detail,
  GOALS_KIND,
  goalsItem,
  goalsItems,
  type InteractiveGoals,
  type InteractiveTermGoal,
  parseGoalsId,
  plainGoals,
  rpcRefs,
} from "./goals.ts";
import {
  DIAGNOSTICS_EVERY,
  MOST_DIAGNOSTICS,
  type Newest,
  newest,
  within,
} from "../_remote/messages.ts";
import { OUTPUTS } from "./outputs.ts";
import { joinRanges, type Processing, type Range, sameRanges, stillChecking } from "./progress.ts";
import { compose, type Diagnostic, definesMain, renderRun, runner } from "./run.ts";

/** Lean's error for a call in a session its file worker no longer has (`RpcNeedsReconnect`). */
const RPC_NEEDS_RECONNECT = -32900;
/** How often Lean's editors keep a session alive; Lean forgets one after a few missed. */
const KEEP_ALIVE_MS = 10_000;
/** The goals items whose references are kept at most, the oldest released first. */
const MOST_KEPT = 64;

/** Where messages come from and go to: the shape of `@paidia/worker`'s `Endpoint`. */
export interface Endpoint {
  post(message: string): void;
  listen(handler: (message: string) => void): void;
}

export interface AdapterOptions {
  /** The host's side: the page, through the remote or the frame. */
  host: Endpoint;
  /** Lean's server. */
  server: Endpoint;
  /** The directory Lean's documents are named in, as a `file:` URI ending in `/`. */
  root: string;
  /** What the site added (docs/plan.md L62). */
  libraries?: readonly Library[];
}

type Json = Record<string, unknown>;
type Id = number | string;

const HOST = "playground:///";
const OUTSIDE = "playground://outside/";
/** How the ids of this worker's own requests to Lean start: the host's are numbers. */
const MINE = "paidia:";
/** What this worker names at `initialize` (D95): a tag's detail. It does not step. */
const FEATURES = ["inspect"];
/** LSP's fields that name a document or a place (the framework's D99 lists them). */
const URI_KEYS = new Set(["uri", "rootUri", "targetUri", "scopeUri", "oldUri", "newUri"]);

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

interface Open {
  /** The host's name. */
  uri: string;
  /** Lean's name. */
  server: string;
  version: number;
  text: string;
}

/** Rewrites LSP's URI fields of a JSON value with `change`, and a workspace edit's keys. */
function rewriteUris(value: unknown, change: (uri: string) => string, key = ""): unknown {
  if (typeof value === "string") return URI_KEYS.has(key) ? change(value) : value;
  if (Array.isArray(value)) return value.map((v) => rewriteUris(v, change, key));
  if (typeof value === "object" && value !== null)
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => {
        if (k === "changes" && typeof v === "object" && v !== null && !Array.isArray(v))
          return [
            k,
            Object.fromEntries(
              Object.entries(v).map(([uri, edits]) => [change(uri), rewriteUris(edits, change)]),
            ),
          ];
        return [k, rewriteUris(v, change, k)];
      }),
    );
  return value;
}

/** A module name Lean takes for a file: its parts identifiers. */
export function moduleName(uri: string): string {
  const name = uri.slice(uri.lastIndexOf("/") + 1).replace(/\.[^.]*$/, "");
  const word = name.replace(/[^A-Za-z0-9_]/g, "_");
  return /^[A-Za-z_]/.test(word) ? word : `M${word}`;
}

/** What Lean says of a module that is not there, with the places it looked in. */
const MISSING =
  /unknown module prefix '(.*?)'[\s\S]*|object file '.*?' of module (\S+) does not exist[\s\S]*/;

/** Lean's message; for a module that is not there, with what there is, if the site added any. */
export function explain(message: string, libraries: readonly Library[]): string {
  if (libraries.length === 0) return message;
  return message.replace(
    MISSING,
    (_, prefix?: string, module?: string) =>
      `unknown module ${module ?? prefix}. This playground has ${available(libraries)}, besides Lean's own Init, Std and Lean.`,
  );
}

/** Starts the adapter between the host and Lean's server; it runs until either side ends. */
export function adapt({ host, server, root, libraries = [] }: AdapterOptions): void {
  const documents = new Map<string, Open>();
  const toServer = new Map<string, string>();
  const toHost = new Map<string, string>();
  /** Lean's names of the hidden copies open now: Lean's messages about them stay here. */
  const hidden = new Set<string>();
  /** The latest diagnostics Lean published for each of its documents, with their version. */
  const diagnostics = new Map<string, { version: number; list: Diagnostic[] }>();
  /**
   * What the host is told of them. Lean says all of a document's again after each command; the
   * host hears the newest a few times a second, and the last once nothing is left to check.
   */
  const news = new Map<string, Newest<Json>>();
  /** What Lean still checks in each of its documents, and what the host was last told. */
  const progress = new Map<string, Range[]>();
  const told = new Map<string, Range[]>();
  /**
   * An empty list Lean published while it still checked, for a host that did not name
   * `checking`, with the version it is for; the version Lean last finished; and the one whose
   * last list is awaited (`ended`).
   */
  const held = new Map<string, { version: number; params: Json }>();
  const done = new Map<string, number>();
  const ending = new Map<string, number>();
  /** Lean's RPC session of each document, connecting or connected, and the connected ids. */
  const sessions = new Map<string, Promise<string>>();
  const alive = new Map<string, string>();
  let keeping: ReturnType<typeof setInterval> | undefined;
  /** What the tags of a goals item stand for in Lean, by the item's `ref`, oldest first. */
  const kept = new Map<string, Kept>();
  /** The `ref` of the latest item with each id, by Lean's document. */
  const latest = new Map<string, string>();
  let refs = 0;
  const waiting: (() => void)[] = [];
  /** What the host named at `initialize`: its features, and the item kinds it shows. */
  let hostFeatures: readonly string[] = [];
  let hostKinds: readonly string[] = [];
  let initializeId: Id | undefined;
  /** Requests this worker made of Lean, by id. */
  const mine = new Map<string, (reply: Json) => void>();
  /** The host's `playground/*` requests that run, by id. */
  const running = new Map<Id, Running>();
  let counter = 0;
  let copies = 0;

  const toHostUri = (uri: string) =>
    toHost.get(uri) ?? (uri.startsWith(HOST) || uri.startsWith(OUTSIDE) ? uri : OUTSIDE);
  const toServerUri = (uri: string) => {
    if (!uri.startsWith(HOST)) return uri;
    let known = toServer.get(uri);
    if (known === undefined) {
      let name = moduleName(uri);
      for (let n = 2; toHost.has(`${root}${name}.lean`); n++) name = `${moduleName(uri)}_${n}`;
      known = `${root}${name}.lean`;
      toServer.set(uri, known);
      toHost.set(known, uri);
    }
    return known;
  };

  const sendHost = (message: Json) => host.post(JSON.stringify({ jsonrpc: "2.0", ...message }));
  const sendServer = (message: Json) =>
    server.post(JSON.stringify(rewriteUris({ jsonrpc: "2.0", ...message }, toServerUri)));
  const notify = () => {
    for (const wake of waiting.splice(0)) wake();
  };

  function newsOf(uri: string): Newest<Json> {
    let known = news.get(uri);
    if (!known) {
      known = newest(DIAGNOSTICS_EVERY, (params) => {
        const list = within(params["diagnostics"] as Diagnostic[], MOST_DIAGNOSTICS);
        sendHost({
          method: "textDocument/publishDiagnostics",
          params: rewriteUris({ ...params, diagnostics: list }, toHostUri),
        });
      });
      news.set(uri, known);
    }
    return known;
  }

  // --- Lean's messages -----------------------------------------------------

  server.listen((raw) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return;
    const message = parsed as Json;
    const id = message["id"] as Id | undefined;
    const method = message["method"];
    if (typeof method !== "string") {
      // One of ours; the host does not hear the answer to one that ended meanwhile.
      if (typeof id === "string" && id.startsWith(MINE)) {
        mine.get(id)?.(message);
        mine.delete(id);
        return;
      }
      if (id !== undefined && id === initializeId && message["result"]) {
        const result = message["result"] as { capabilities?: Json };
        const capabilities = result.capabilities ?? {};
        const sync = capabilities["textDocumentSync"];
        result.capabilities = {
          ...capabilities,
          // Whole documents: the worker keeps each one's text for its runs.
          textDocumentSync: typeof sync === "object" && sync !== null ? { ...sync, change: 1 } : 1,
          experimental: {
            ...(capabilities["experimental"] as Json | undefined),
            playground: { version: PROTOCOL_VERSION, outputs: OUTPUTS, features: FEATURES },
          },
        };
      }
      host.post(JSON.stringify(rewriteUris(message, toHostUri)));
      return;
    }
    // A request of Lean's own (registering a file watcher): there is nothing to give.
    if (id !== undefined) {
      sendServer({ id, result: null });
      return;
    }
    const params = (message["params"] ?? {}) as Json;
    if (method === "textDocument/publishDiagnostics") {
      const uri = String(params["uri"]);
      const given = (params["diagnostics"] as Diagnostic[] | undefined) ?? [];
      const list = given.map((d) => ({ ...d, message: explain(d.message, libraries) }));
      const version = (params["version"] as number | undefined) ?? 0;
      diagnostics.set(uri, { version, list });
      notify();
      if (!toHost.has(uri)) return;
      const shown = { ...params, diagnostics: list.filter((d) => !d.isSilent) };
      // Lean reports as it goes, and first reports nothing. A host that named `checking` (the
      // manifest's `remote.features`) hears what Lean still checks, so it gets the list at once;
      // for any other, an empty list waits for the end of that version's check, so that it sees
      // no "no problems" that is not so.
      if (
        shown.diagnostics.length === 0 &&
        done.get(uri) !== version &&
        !hostFeatures.includes("checking")
      )
        held.set(uri, { version, params: shown });
      else {
        held.delete(uri);
        newsOf(uri).push(shown);
        // Of a short document Lean says its only list after "nothing is left to check".
        if (done.get(uri) === version) newsOf(uri).flush();
      }
    } else if (method === "$/lean/fileProgress") {
      const document = params["textDocument"] as { uri: string; version?: number };
      const ranges = stillChecking((params["processing"] as Processing[] | undefined) ?? []);
      progress.set(document.uri, ranges);
      notify();
      if (ranges.length === 0) ended(document.uri, document.version);
      else {
        ending.delete(document.uri);
        checking(document.uri, document.version, ranges);
      }
    }
    // Lean's other notifications (`$/lean/ileanInfoUpdate`, logs) are its editor's.
  });

  /**
   * Lean has nothing left to check of a document. Of one whose imports fail it says so just before
   * its only list, so where it has listed nothing, the end waits for `waitForDiagnostics`, which
   * Lean answers after the last list.
   */
  function ended(server: string, version: number | undefined): void {
    const published = diagnostics.get(server);
    const listed = published?.version === version && (published?.list.length ?? 0) > 0;
    if (version === undefined || listed || done.get(server) === version || !toHost.has(server)) {
      finish(server, version);
      return;
    }
    if (ending.get(server) === version) return;
    ending.set(server, version);
    const id = `${MINE}${++counter}`;
    mine.set(id, () => {
      if (ending.get(server) === version) finish(server, version);
    });
    sendServer({ id, method: "textDocument/waitForDiagnostics", params: { uri: server, version } });
  }

  /** Tells the host that a document is checked, after the last list of its diagnostics. */
  function finish(server: string, version: number | undefined): void {
    ending.delete(server);
    news.get(server)?.flush();
    checking(server, version, []);
    if (version === undefined) return;
    done.set(server, version);
    // Only the finished version's list: one held for a later version waits for its check.
    const waiting = held.get(server);
    if (waiting?.version !== version) return;
    held.delete(server);
    sendHost({
      method: "textDocument/publishDiagnostics",
      params: rewriteUris(waiting.params, toHostUri),
    });
  }

  /** Tells the host what of one of its documents Lean still checks, if it named the feature. */
  function checking(server: string, version: number | undefined, ranges: Range[]): void {
    const uri = toHost.get(server);
    if (!hostFeatures.includes("checking") || uri === undefined || !documents.has(uri)) return;
    const joined = joinRanges(ranges);
    const last = told.get(uri);
    if (last && sameRanges(last, joined)) return;
    if (!last && joined.length === 0) return;
    told.set(uri, joined);
    sendHost({
      method: METHOD.checking.name,
      params: {
        textDocument: { uri, ...(version === undefined ? {} : { version }) },
        ranges: joined,
      },
    });
  }

  // --- The host's messages -------------------------------------------------

  host.listen((raw) => {
    let message: Json;
    try {
      message = JSON.parse(raw) as Json;
    } catch {
      return;
    }
    const method = message["method"];
    const id = message["id"] as Id | undefined;
    const params = (message["params"] ?? {}) as Json;
    if (typeof method !== "string") {
      // The host's answer to a request of Lean's: none reaches it (answered above).
      return;
    }
    switch (method) {
      case "initialize": {
        initializeId = id;
        const host = (
          params["capabilities"] as
            | { experimental?: { playground?: { features?: unknown; kinds?: unknown } } }
            | undefined
        )?.experimental?.playground;
        const strings = (value: unknown) =>
          Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
        hostFeatures = strings(host?.features);
        hostKinds = strings(host?.kinds);
        // The host's process id means nothing where Lean runs.
        sendServer({ ...message, params: { ...params, processId: null, rootUri: null } });
        return;
      }
      case "textDocument/didOpen": {
        const td = params["textDocument"] as { uri: string; version: number; text: string };
        documents.set(td.uri, {
          uri: td.uri,
          server: toServerUri(td.uri),
          version: td.version,
          text: td.text,
        });
        // Lean's own name for the language, whatever the manifest's id.
        sendServer({ ...message, params: { textDocument: { ...td, languageId: "lean4" } } });
        return;
      }
      case "textDocument/didChange": {
        const p = params as {
          textDocument: { uri: string; version: number };
          contentChanges: { text: string; range?: unknown }[];
        };
        const doc = documents.get(p.textDocument.uri);
        const change = p.contentChanges.at(-1);
        outdated(p.textDocument.uri, "the document changed");
        if (doc && change && change.range === undefined) {
          doc.version = p.textDocument.version;
          doc.text = change.text;
        }
        break;
      }
      case "textDocument/didClose": {
        const uri = (params["textDocument"] as { uri: string }).uri;
        const doc = documents.get(uri);
        outdated(uri, "the document was closed");
        documents.delete(uri);
        told.delete(uri);
        if (doc) {
          diagnostics.delete(doc.server);
          news.get(doc.server)?.stop();
          news.delete(doc.server);
          progress.delete(doc.server);
          held.delete(doc.server);
          done.delete(doc.server);
          ending.delete(doc.server);
          // Lean ends the document's sessions with its file worker.
          forget(doc.server);
        }
        break;
      }
      case "$/cancelRequest": {
        const target = running.get((params as { id: Id }).id);
        if (target) {
          target.end(new Cancelled());
          return;
        }
        break;
      }
      case METHODS.produce:
      case METHODS.action:
      case METHODS.reset:
      case METHODS.release:
      case METHOD.inspect.name:
        void playground(method, id, params);
        return;
    }
    sendServer(message);
  });

  // --- Asking Lean -----------------------------------------------------------

  interface Running {
    /** The host's document it is about. */
    uri?: string | undefined;
    /** Ends it with `reason`, and the requests it made of Lean. */
    end(reason: Error): void;
    /** Lean's requests made for it, cancelled with it. */
    asked: Set<string>;
    /** Hidden copies opened for it, closed with it. */
    copies: Set<string>;
  }

  /**
   * Ends every waiting request about `uri`, whose text is not what it was asked about any more. Lean
   * ends its own; but a run goes on with what Lean says next, which is about the new text.
   */
  function outdated(uri: string, message: string): void {
    const reason = new Rpc(ErrorCodes.ContentModified, message);
    for (const run of running.values()) if (run.uri === uri) run.end(reason);
  }

  function ask(method: string, params: unknown, run: Running, signal: AbortSignal): Promise<Json> {
    const id = `${MINE}${++counter}`;
    run.asked.add(id);
    return new Promise<Json>((resolve, reject) => {
      if (signal.aborted) {
        reject(signal.reason);
        return;
      }
      const onAbort = () => {
        mine.delete(id);
        reject(signal.reason);
      };
      signal.addEventListener("abort", onAbort, { once: true });
      mine.set(id, (reply) => {
        run.asked.delete(id);
        signal.removeEventListener("abort", onAbort);
        const failure = reply["error"] as { code?: number; message?: string } | undefined;
        if (failure)
          reject(new Rpc(failure.code ?? ErrorCodes.InternalError, failure.message ?? method));
        else resolve(reply);
      });
      sendServer({ id, method, params });
    });
  }

  const result = async (promise: Promise<Json>) => (await promise)["result"];

  // --- Lean's RPC ---------------------------------------------------------------

  interface Kept {
    server: string;
    session: string;
    /** Each item's tags, by item id, then tag id. */
    tags: Map<string, Map<string, unknown>>;
    refs: unknown[];
  }

  /** The session of `server`'s document: the one there is, or a new one. */
  function connect(server: string): Promise<string> {
    const known = sessions.get(server);
    if (known) return known;
    // Not the request's own: the session outlives it, so its cancel does not reach this.
    const own: Running = { end() {}, asked: new Set(), copies: new Set() };
    const connecting = result(
      ask("$/lean/rpc/connect", { uri: server }, own, new AbortController().signal),
    ).then((r) => {
      const id = (r as { sessionId: string }).sessionId;
      alive.set(server, id);
      keepAlive();
      return id;
    });
    sessions.set(server, connecting);
    connecting.catch(() => {
      if (sessions.get(server) === connecting) sessions.delete(server);
    });
    return connecting;
  }

  function keepAlive(): void {
    if (keeping !== undefined) return;
    keeping = setInterval(() => {
      for (const [uri, sessionId] of alive)
        sendServer({ method: "$/lean/rpc/keepAlive", params: { uri, sessionId } });
    }, KEEP_ALIVE_MS);
    // Under Node the timer keeps nothing running; a browser's worker has no `unref`.
    (keeping as { unref?: () => void }).unref?.();
  }

  /** Forgets `server`'s session (`session`, or any) and what was kept in it. */
  function forget(server: string, session?: string): void {
    if (session === undefined || alive.get(server) === session) {
      sessions.delete(server);
      alive.delete(server);
    }
    for (const [ref, k] of kept)
      if (k.server === server && (session === undefined || k.session === session)) kept.delete(ref);
  }

  /** Runs `use` in `server`'s session, once more in a new one if Lean asks to connect again. */
  async function withSession<T>(server: string, use: (session: string) => Promise<T>): Promise<T> {
    const session = await connect(server);
    try {
      return await use(session);
    } catch (error) {
      if (!(error instanceof Rpc && error.code === RPC_NEEDS_RECONNECT)) throw error;
      forget(server, session);
      return use(await connect(server));
    }
  }

  function call(
    server: string,
    session: string,
    position: { line: number; character: number },
    method: string,
    params: unknown,
    run: Running,
    signal: AbortSignal,
  ) {
    return result(
      ask(
        "$/lean/rpc/call",
        { textDocument: { uri: server }, position, sessionId: session, method, params },
        run,
        signal,
      ),
    );
  }

  function release(server: string, session: string, list: unknown[]): void {
    if (list.length > 0 && alive.get(server) === session)
      sendServer({
        method: "$/lean/rpc/release",
        params: { uri: server, sessionId: session, refs: list },
      });
  }

  /** Keeps an answer's references for the items that carry `ref`, within `MOST_KEPT`. */
  function keep(ref: string, k: Kept): void {
    kept.set(ref, k);
    for (const id of k.tags.keys()) latest.set(`${k.server} ${id}`, ref);
    for (const oldest of kept.keys()) {
      if (kept.size <= MOST_KEPT) break;
      drop(oldest);
    }
  }

  function drop(ref: string): void {
    const k = kept.get(ref);
    if (!k) return;
    kept.delete(ref);
    for (const id of k.tags.keys())
      if (latest.get(`${k.server} ${id}`) === ref) latest.delete(`${k.server} ${id}`);
    release(k.server, k.session, k.refs);
  }

  /** Resolves once `ready()` holds, re-checking at every message of Lean's. */
  function until(ready: () => boolean, signal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      const check = () => {
        if (signal.aborted) reject(signal.reason);
        else if (ready()) resolve();
        else waiting.push(check);
      };
      signal.addEventListener("abort", check, { once: true });
      check();
    });
  }

  /** The diagnostics of `server`'s document at `version`, once Lean has checked all of it. */
  async function checked(
    server: string,
    version: number,
    run: Running,
    signal: AbortSignal,
  ): Promise<Diagnostic[]> {
    await ask("textDocument/waitForDiagnostics", { uri: server, version }, run, signal);
    await until(() => {
      const published = diagnostics.get(server);
      return (
        published !== undefined &&
        published.version >= version &&
        (progress.get(server)?.length ?? 0) === 0
      );
    }, signal);
    return diagnostics.get(server)?.list ?? [];
  }

  // --- playground/* ----------------------------------------------------------

  async function playground(method: string, id: Id | undefined, params: Json) {
    if (method === METHODS.release) {
      const released = params["refs"];
      if (Array.isArray(released)) for (const ref of released) drop(String(ref));
      return;
    }
    if (id === undefined) return;
    if (method === METHODS.reset) {
      sendHost({ id, result: null });
      return;
    }
    const controller = new AbortController();
    const run: Running = {
      uri: (params["textDocument"] as { uri?: string } | undefined)?.uri,
      asked: new Set(),
      copies: new Set(),
      end: (reason) => {
        controller.abort(reason);
        for (const asked of run.asked)
          sendServer({ method: "$/cancelRequest", params: { id: asked } });
      },
    };
    running.set(id, run);
    // Lean checks each document in a process of its own, so no other one holds this up: the run begins.
    if (method === METHODS.produce)
      sendHost({ method: METHOD.items.name, params: { request: id, items: [] } });
    try {
      sendHost({ id, result: await answer(method, params, run, controller.signal) });
    } catch (thrown) {
      const error = controller.signal.aborted ? controller.signal.reason : thrown;
      const code =
        error instanceof Cancelled
          ? ErrorCodes.RequestCancelled
          : error instanceof Rpc
            ? error.code
            : ErrorCodes.InternalError;
      const message = error instanceof Error ? error.message : String(error);
      sendHost({ id, error: { code, message } });
    } finally {
      running.delete(id);
      for (const copy of run.copies) close(copy);
    }
  }

  async function answer(
    method: string,
    params: Json,
    run: Running,
    signal: AbortSignal,
  ): Promise<unknown> {
    if (method !== METHODS.produce && method !== METHOD.inspect.name)
      throw new Rpc(ErrorCodes.MethodNotFound, `unknown ${method}`);
    const uri = (params["textDocument"] as { uri: string }).uri;
    const doc = documents.get(uri);
    if (!doc) throw new Rpc(ErrorCodes.InvalidParams, `no open document ${uri}`);
    if (method === METHOD.inspect.name)
      return inspect(doc, String(params["item"]), String(params["tag"]), run, signal);
    const output = params["output"];
    if (output === "goals") {
      const range = params["range"] as { start: { line: number; character: number } } | undefined;
      return goals(doc, range?.start ?? { line: 0, character: 0 }, run, signal);
    }
    if (output === "run")
      return runDocument(
        doc,
        (params["context"] as { text: string; role: string }[] | undefined) ?? [],
        typeof params["stdin"] === "string" ? params["stdin"] : "",
        Array.isArray(params["argv"]) ? params["argv"].map(String) : [],
        run,
        signal,
      );
    throw new Rpc(ErrorCodes.InvalidParams, `no output ${String(output)}`);
  }

  async function goals(
    doc: Open,
    position: { line: number; character: number },
    run: Running,
    signal: AbortSignal,
  ) {
    const textDocument = { uri: doc.server };
    if (!hostKinds.includes(GOALS_KIND)) {
      const [plain, term] = await Promise.all([
        result(ask("$/lean/plainGoal", { textDocument, position }, run, signal)),
        result(ask("$/lean/plainTermGoal", { textDocument, position }, run, signal)),
      ]);
      return {
        status: "ok",
        items: plainGoals(plain as { goals?: string[] } | null, term as { goal?: string } | null),
      };
    }
    const at = { textDocument, position };
    return withSession(doc.server, async (session) => {
      const [tactic, term] = await Promise.all([
        call(doc.server, session, position, "Lean.Widget.getInteractiveGoals", at, run, signal),
        call(doc.server, session, position, "Lean.Widget.getInteractiveTermGoal", at, run, signal),
      ]);
      const built = goalsItems(tactic as InteractiveGoals, term as InteractiveTermGoal, position);
      const held = rpcRefs([tactic, term]);
      if (held.length === 0 || signal.aborted) {
        release(doc.server, session, held);
        return { status: "ok", items: built.items };
      }
      const ref = `lean:${++refs}`;
      keep(ref, { server: doc.server, session, tags: built.refs, refs: held });
      const items = built.items.map((item) => (item.id ? { ...item, ref } : item));
      return { status: "ok", items };
    });
  }

  /**
   * A tag's detail: its reference, kept with its item; or, when Lean forgot the session, the
   * goals asked again where the item was and the tag found by its id.
   */
  async function inspect(
    doc: Open,
    item: string,
    tag: string,
    run: Running,
    signal: AbortSignal,
  ): Promise<{ contents: string; definition?: Range }> {
    const at = parseGoalsId(item);
    if (!at) return { contents: "" };
    const k = kept.get(latest.get(`${doc.server} ${item}`) ?? "");
    if (k && alive.get(doc.server) === k.session) {
      const info = k.tags.get(item)?.get(tag);
      if (info === undefined) return { contents: "" };
      try {
        return await describe(doc, k.session, at.position, info, run, signal);
      } catch (error) {
        if (!(error instanceof Rpc && error.code === RPC_NEEDS_RECONNECT)) throw error;
        forget(doc.server, k.session);
      }
    }
    return withSession(doc.server, async (session) => {
      const asked = { textDocument: { uri: doc.server }, position: at.position };
      const method =
        at.which === "goals"
          ? "Lean.Widget.getInteractiveGoals"
          : "Lean.Widget.getInteractiveTermGoal";
      const reply = await call(doc.server, session, at.position, method, asked, run, signal);
      try {
        const of =
          at.which === "goals"
            ? ((reply as InteractiveGoals)?.goals ?? [])
            : reply
              ? [reply as NonNullable<InteractiveTermGoal>]
              : [];
        const info = of.length > 0 ? goalsItem(item, of).refs.get(tag) : undefined;
        if (info === undefined) return { contents: "" };
        return await describe(doc, session, at.position, info, run, signal);
      } finally {
        release(doc.server, session, rpcRefs(reply));
      }
    });
  }

  /** The type and docstring of what `info` stands for, and where the document defines it. */
  async function describe(
    doc: Open,
    session: string,
    position: { line: number; character: number },
    info: unknown,
    run: Running,
    signal: AbortSignal,
  ): Promise<{ contents: string; definition?: Range }> {
    const [interactive, locations] = await Promise.all([
      call(
        doc.server,
        session,
        position,
        "Lean.Widget.InteractiveDiagnostics.infoToInteractive",
        info,
        run,
        signal,
      ),
      call(
        doc.server,
        session,
        position,
        "Lean.Widget.getGoToLocation",
        { kind: "definition", info },
        run,
        signal,
      ).catch(() => null),
    ]);
    // Its answer is tagged too; the host shows it as text, so nothing of it is kept.
    release(doc.server, session, rpcRefs(interactive));
    const contents = detail(interactive as Parameters<typeof detail>[0]);
    const found = (Array.isArray(locations) ? locations : []) as {
      targetUri?: string;
      targetSelectionRange?: Range;
    }[];
    const here = found.find((l) => l.targetUri === doc.server)?.targetSelectionRange;
    return here ? { contents, definition: here } : { contents };
  }

  /** Opens a hidden document with `text`, for `run`: Lean checks it as its own. */
  function open(text: string, run: Running): Open {
    // Beside the host's documents, never one of them: theirs are directly in `root`.
    const server = `${root}hidden/Run${++copies}.lean`;
    hidden.add(server);
    run.copies.add(server);
    sendServer({
      method: "textDocument/didOpen",
      params: { textDocument: { uri: server, languageId: "lean4", version: 1, text } },
    });
    return { uri: server, server, version: 1, text };
  }

  function close(server: string): void {
    sendServer({ method: "textDocument/didClose", params: { textDocument: { uri: server } } });
    hidden.delete(server);
    diagnostics.delete(server);
    progress.delete(server);
  }

  /**
   * Checks the document and gives its messages; one that defines `main`, or has tests, is
   * checked again as a hidden copy with them after it.
   */
  async function runDocument(
    doc: Open,
    context: { text: string; role: string }[],
    stdin: string,
    argv: string[],
    run: Running,
    signal: AbortSignal,
  ) {
    const lines = doc.text.split("\n").length;
    const own = await checked(doc.server, doc.version, run, signal);
    const symbols = await result(
      ask("textDocument/documentSymbol", { textDocument: { uri: doc.server } }, run, signal),
    );
    const program = definesMain(symbols) ? runner(stdin, argv) : "";
    if (program === "" && context.length === 0) return renderRun(own, 0, lines);
    // A document Lean rejects is not run: its messages are the answer, as a compiler's would be.
    if (own.some((d) => (d.severity ?? 1) === 1)) return renderRun(own, 0, lines);
    const { text, offset } = compose(doc.text, context, program);
    const copy = open(text, run);
    return renderRun(await checked(copy.server, copy.version, run, signal), offset, lines);
  }
}
