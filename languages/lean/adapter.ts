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
 *   (`textDocument/waitForDiagnostics`). A text that is not the document's is checked as a hidden copy,
 *   so that the host never hears of it. One that defines `main` is then run in a process of its own (`program`).
 * - **A page's proofs** (`check`): the page's tests declare theorems with `sorry`, and each has a verdict once the
 *   document has no error. Lean judges them in processes of their own (`judge`; judge.lean).
 * - **A command without an end** (`_remote/stopped.ts`): Lean hears no cancel while it runs a
 *   program, so after Stop its document is closed, which ends its file worker, and opened again
 *   up to that command; so it is where a command ended the file worker, by a stack overflow. An edit
 *   of a command that runs a program (`RUNS`) opens the document anew too.
 * - Lean's own requests to its client (watching files) are answered here, with nothing.
 */
import {
  type DocumentContextParams,
  ErrorCodes,
  METHOD,
  type ProduceParams,
  PROTOCOL_VERSION,
  renameUris,
} from "@paidia/protocol";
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
  bounded,
  CHECKING,
  DIAGNOSTICS_EVERY,
  MOST_DIAGNOSTICS,
  MOST_RUN,
  type Newest,
  newest,
  newestOfEach,
  within,
} from "../_remote/messages.ts";
import { Checks, Report } from "../checks.ts";
import { gatherPrints } from "../gather.ts";
import { commandAt, from, NOT_CHECKED, reaches, STOP_GRACE, upTo } from "../_remote/stopped.ts";
import {
  before,
  joinRanges,
  type Position,
  type Processing,
  type Range,
  sameRanges,
  stillChecking,
} from "./progress.ts";
import {
  type Diagnostic,
  firstLinesOf,
  INFORMATION,
  isMain,
  type JudgeProofs,
  mains,
  type Rendered,
  renderRun,
  type RunProgram,
  untilExit,
} from "./run.ts";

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
  /** Calls the handler when a stack overflow ends the check of some document. */
  onOverflow?: (handler: () => void) => void;
  /** Runs a document that defines `main`. */
  program: RunProgram;
  /** Judges the proofs that a page asks for. */
  judge: JudgeProofs;
  /** What the site added (docs/plan.md L62). */
  libraries?: readonly Library[];
}

/** What the page's tests are called. */
const TESTS = "tests.lean";

type Json = Record<string, unknown>;
type Id = number | string;

const HOST = "playground:///";
const OUTSIDE = "playground://outside/";
/** How the ids of this worker's own requests to Lean start: the host's are numbers. */
const MINE = "paidia:";
/** What this worker names at `initialize` (D95): a tag's detail. It does not step. */
const FEATURES = ["inspect"];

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

/** A module name Lean takes for a file: its parts identifiers. */
export function moduleName(uri: string): string {
  const name = uri.slice(uri.lastIndexOf("/") + 1).replace(/\.[^.]*$/, "");
  const word = name.replace(/[^A-Za-z0-9_]/g, "_");
  return /^[A-Za-z_]/.test(word) ? word : `M${word}`;
}

/** What Lean says of a module that is not there, with the places it looked in. */
const MISSING =
  /unknown module prefix '(.*?)'[\s\S]*|object file '.*?' of module (\S+) does not exist[\s\S]*/;

/** Lean's message; for a module that is not there, with what there is and not where Lean looked. */
export function explain(message: string, libraries: readonly Library[]): string {
  const there =
    libraries.length === 0
      ? "Lean's own Init, Std and Lean, and no other library"
      : `${available(libraries)}, besides Lean's own Init, Std and Lean`;
  return message.replace(
    MISSING,
    (_, prefix?: string, module?: string) =>
      `unknown module ${module ?? prefix}. This playground has ${there}.`,
  );
}

/** Lean's errors for a request whose file worker ended by itself (`workerExited`, `workerCrashed`). */
const WORKER_ENDED = [-32901, -32902];
/**
 * Where one command of Lean's ends and the next begins: a line that starts at the margin, but not after
 * `… in`, a comment or an attribute.
 */
const NEXT_COMMAND = /(?<!(?:\bin(?:\s*--.*)?|-\/|^--.*|^@\[.*\])\s*)\n(?=\S)/m;
/** Whether a run waits for the whole document, so that Stop ends that too. */
const checksAll = ({ output }: { output?: unknown }) => output === "run" || output === "check";

const isWrong = ({ severity = 1 }: Diagnostic) => severity === 1;

/** What runs a program within a command, which does not hear that its check was given up. */
const RUNS =
  /#eval|#guard\b|\brun_(?:cmd|elab|meta|tac)\b|\bnative_decide\b|\+native\b|\bby_elab\b/;

const STOPPED = "Stopped here. Lean checks the text from here on once it changes or runs again.";
const ENDED =
  "This command ended Lean's process, most likely by a stack overflow. Lean has not checked the text after it.";

/** Starts the adapter between the host and Lean's server; it runs until either side ends. */
export function adapt({
  host,
  server,
  root,
  onOverflow = () => {},
  program,
  judge,
  libraries = [],
}: AdapterOptions): void {
  const documents = new Map<string, Open>();
  /** The line where the reader's code starts in each, after the page's own (`documentContext`). */
  const firstLines = new Map<string, number>();
  const toServer = new Map<string, string>();
  const toHost = new Map<string, string>();
  /** The hidden copies open now, by Lean's name, with their text: Lean's messages about them stay here. */
  const copyTexts = new Map<string, string>();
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
  /** The host's documents of which Lean has only the start (`cut`), each with what is said there. */
  const cuts = new Map<string, Diagnostic>();
  /** The messages of a document whose file worker a command ended, with one that says so. */
  const crashed = new Map<string, Diagnostic[]>();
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
    server.post(JSON.stringify(renameUris({ jsonrpc: "2.0", ...message }, toServerUri)));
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
          params: renameUris({ ...params, diagnostics: list }, toHostUri),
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
            playground: { version: PROTOCOL_VERSION, features: FEATURES },
          },
        };
      }
      host.post(JSON.stringify(renameUris(message, toHostUri)));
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
      const hostUri = toHost.get(uri);
      if (hostUri === undefined) return;
      const note = cuts.get(hostUri);
      const diagnosed = [...list.filter((d) => !d.isSilent), ...(note ? [note] : [])];
      const shown = { ...params, diagnostics: diagnosed };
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
      const processing = (params["processing"] as Processing[] | undefined) ?? [];
      const ranges = stillChecking(processing);
      const [at] = progress.get(document.uri) ?? [];
      // Lean says a fatal error of a failed import too, but then it has said that nothing is left.
      if (at && ranges.length === 0 && processing.length > 0) {
        crash(document.uri, at.start);
        return;
      }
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
      params: renameUris(waiting.params, toHostUri),
    });
  }

  /** Tells the host what of one of its documents Lean still checks, if it named the feature. */
  function checking(server: string, version: number | undefined, ranges: Range[]): void {
    const uri = toHost.get(server);
    if (!hostFeatures.includes("checking") || uri === undefined || !documents.has(uri)) return;
    // The host hears that a check begins before it hears what the check finds.
    const begins = ranges.length > 0 && (told.get(uri)?.length ?? 0) === 0;
    tellings.push(uri, { version, ranges: joinRanges(ranges) }, begins);
  }

  const tellings = newestOfEach<string, { version: number | undefined; ranges: Range[] }>(
    CHECKING,
    (uri, { version, ranges }) => {
      const last = told.get(uri);
      if (last ? sameRanges(last, ranges) : ranges.length === 0) return;
      told.set(uri, ranges);
      sendHost({
        method: METHOD.checking.name,
        params: {
          textDocument: { uri, ...(version === undefined ? {} : { version }) },
          ranges,
        },
      });
    },
  );

  // --- A command without an end ---------------------------------------------

  /** Gives Lean a document anew, with `text`: what its file worker computed ends with it. */
  function again(doc: Open, text: string): void {
    const { server, version } = doc;
    sendServer({ method: "textDocument/didClose", params: { textDocument: { uri: server } } });
    letGo(server);
    const textDocument = { uri: server, languageId: "lean4", version, text };
    sendServer({ method: "textDocument/didOpen", params: { textDocument } });
  }

  /** Forgets what Lean said of a document that is closed; its file worker's sessions end with it. */
  function letGo(server: string): void {
    diagnostics.delete(server);
    progress.delete(server);
    held.delete(server);
    done.delete(server);
    ending.delete(server);
    crashed.delete(server);
    forget(server);
  }

  /** Leaves Lean a document up to the command it is at, and says `message` there. */
  function cut(doc: Open, place: Position, severity: number, message: string): void {
    cuts.set(doc.uri, { range: commandAt(doc.text, place), severity, message });
    again(doc, upTo(doc.text, place));
  }

  /** Lean has all of `doc` again. */
  function whole(doc: Open): void {
    if (cuts.delete(doc.uri)) again(doc, doc.text);
  }

  /** The reader stopped a run about `uri`: unless its check ends now or another run asks for it. */
  function stopped(uri: string): void {
    const version = documents.get(uri)?.version;
    setTimeout(() => {
      const doc = documents.get(uri);
      const [at] = progress.get(doc?.server ?? "") ?? [];
      if (!doc || !at || doc.version !== version || cuts.has(uri)) return;
      if ([...running.values()].some((run) => checksAll(run) && run.uri === uri)) return;
      cut(doc, at.start, INFORMATION, STOPPED);
    }, STOP_GRACE);
  }

  /** The command at `place` ended the file worker of a document, which may be a hidden copy. */
  function crash(server: string, place: Position): void {
    const doc = documents.get(toHost.get(server) ?? "");
    const text = doc?.text ?? copyTexts.get(server) ?? "";
    const message = { range: commandAt(text, place), severity: 1, message: ENDED };
    const list = [...(diagnostics.get(server)?.list ?? []), message];
    // What is before the command did not end it: if Lean ends there too, it stays closed until an edit.
    if (doc && !cuts.has(doc.uri)) cut(doc, place, 1, ENDED);
    crashed.set(server, list);
    notify();
  }

  // Lean says so only once the process has ended, which takes ten seconds and more where the machine
  // keeps an image of it. If two documents are being checked, it is not known here which one it was.
  onOverflow(() => {
    const checked = [...progress].filter(([, ranges]) => ranges.length > 0);
    const [[uri, [at]] = ["", []]] = checked;
    if (checked.length === 1 && at) crash(uri, at.start);
  });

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
          const old = doc.text;
          doc.version = p.textDocument.version;
          doc.text = change.text;
          const [at] = progress.get(doc.server) ?? [];
          const isCut = cuts.delete(doc.uri);
          crashed.delete(doc.server);
          if (
            at &&
            !isCut &&
            RUNS.test(from(old, at.start).split(NEXT_COMMAND, 1)[0] ?? "") &&
            reaches(old, doc.text, at.start, NEXT_COMMAND)
          ) {
            again(doc, doc.text);
            return;
          }
        }
        break;
      }
      case "textDocument/didClose": {
        const uri = (params["textDocument"] as { uri: string }).uri;
        const doc = documents.get(uri);
        outdated(uri, "the document was closed");
        documents.delete(uri);
        firstLines.delete(uri);
        told.delete(uri);
        tellings.forget(uri);
        cuts.delete(uri);
        if (doc) {
          news.get(doc.server)?.stop();
          news.delete(doc.server);
          letGo(doc.server);
        }
        break;
      }
      case "$/cancelRequest": {
        const target = running.get((params as { id: Id }).id);
        if (target) {
          target.end(new Cancelled());
          if (checksAll(target) && target.uri !== undefined) stopped(target.uri);
          return;
        }
        break;
      }
      case METHOD.documentContext.name: {
        const { textDocument, firstLine } = params as DocumentContextParams;
        firstLines.set(textDocument.uri, firstLine);
        return;
      }
    }
    // The framework's own requests are answered here: Lean knows none of them.
    if (method.startsWith("playground/")) void playground(method, id, params);
    else sendServer(message);
  });

  // --- Asking Lean -----------------------------------------------------------

  interface Running {
    /** The host's document it is about, and the output it asks for. */
    uri?: string | undefined;
    output?: unknown;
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
    let isAnswered = false;
    let failure: unknown;
    ask("textDocument/waitForDiagnostics", { uri: server, version }, run, signal)
      .catch((error: unknown) => {
        // A command may end the file worker, which Lean says to who waits, and then of the document.
        if (!(error instanceof Rpc && WORKER_ENDED.includes(error.code))) failure = error;
      })
      .finally(() => {
        isAnswered = true;
        notify();
      });
    await until(() => {
      const published = diagnostics.get(server);
      return (
        crashed.has(server) ||
        failure !== undefined ||
        (isAnswered &&
          published !== undefined &&
          published.version >= version &&
          (progress.get(server)?.length ?? 0) === 0)
      );
    }, signal);
    if (failure !== undefined && !crashed.has(server)) throw failure;
    return crashed.get(server) ?? diagnostics.get(server)?.list ?? [];
  }

  // --- playground/* ----------------------------------------------------------

  async function playground(method: string, id: Id | undefined, params: Json) {
    if (method === METHOD.release.name) {
      const released = params["refs"];
      if (Array.isArray(released)) for (const ref of released) drop(String(ref));
      return;
    }
    if (id === undefined) return;
    if (method === METHOD.reset.name) {
      sendHost({ id, result: null });
      return;
    }
    const controller = new AbortController();
    const run: Running = {
      uri: (params["textDocument"] as { uri?: string } | undefined)?.uri,
      output: params["output"],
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
    const show = (items: Rendered["items"]) => {
      if (!controller.signal.aborted)
        sendHost({ method: METHOD.items.name, params: { request: id, items } });
    };
    if (method === METHOD.produce.name) show([]);
    const step = (name: string) =>
      sendHost({ method: METHOD.progress.name, params: { request: id, step: name } });
    try {
      const { signal } = controller;
      sendHost({ id, result: await answer(method, params, { emit: show, step }, run, signal) });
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
    told: { emit(items: Rendered["items"]): void; step(name: string): void },
    run: Running,
    signal: AbortSignal,
  ): Promise<unknown> {
    if (method !== METHOD.produce.name && method !== METHOD.inspect.name)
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
      return runDocument(doc, params as unknown as ProduceParams, told.emit, run, signal);
    if (output === "check")
      return judgeDocument(doc, params as unknown as ProduceParams, told, run, signal);
    throw new Rpc(ErrorCodes.InvalidParams, `no output ${String(output)}`);
  }

  async function goals(
    doc: Open,
    position: { line: number; character: number },
    run: Running,
    signal: AbortSignal,
  ) {
    const end = cuts.get(doc.uri)?.range.start;
    if (end && before(end, position)) throw new Rpc(ErrorCodes.RequestFailed, NOT_CHECKED);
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
    copyTexts.set(server, text);
    run.copies.add(server);
    sendServer({
      method: "textDocument/didOpen",
      params: { textDocument: { uri: server, languageId: "lean4", version: 1, text } },
    });
    return { uri: server, server, version: 1, text };
  }

  function close(server: string): void {
    sendServer({ method: "textDocument/didClose", params: { textDocument: { uri: server } } });
    copyTexts.delete(server);
    letGo(server);
  }

  /** The text that is asked about, where the reader's code starts in it, and Lean's messages on all of it. */
  async function wholeText(
    doc: Open,
    textDocument: ProduceParams["textDocument"],
    run: Running,
    signal: AbortSignal,
  ) {
    const { text = doc.text } = textDocument;
    const firstLine =
      textDocument.text === undefined
        ? (firstLines.get(doc.uri) ?? 0)
        : (textDocument.firstLine ?? 0);
    if (text === doc.text) whole(doc);
    const asked = text === doc.text ? doc : open(text, run);
    const messages = await checked(asked.server, asked.version, run, signal);
    return { text, firstLine, asked, messages };
  }

  /** A verdict for each theorem that the page's tests ask for; none where the text has an error. */
  async function judgeDocument(
    doc: Open,
    { textDocument, tests }: ProduceParams,
    told: ConstructorParameters<typeof Checks>[0],
    run: Running,
    signal: AbortSignal,
  ): Promise<Rendered> {
    if (tests === undefined) return { status: "ok", items: [] };
    const { text, firstLine, messages } = await wholeText(doc, textDocument, run, signal);
    const errors = messages.filter(isWrong);
    if (errors.length > 0) return renderRun(errors, firstLine, text.split("\n").length);
    const checks = new Checks(told);
    const report = new Report(checks);
    let said = "";
    const proofs = { text, hidden: firstLinesOf(text, firstLine), tests };
    const read = (piece: string) => {
      said = (said + piece).slice(0, MOST_RUN);
      report.write(piece);
    };
    const failure = await judge(proofs, read, signal);
    const [, event, why] = /^(wrong|refused) (.*)$/m.exec(said) ?? [];
    if (event === "refused") {
      const at = { line: text.split("\n").length - 1, character: 0 };
      const message = (why ?? "").replaceAll("\\n", "\n");
      return renderRun([{ range: { start: at, end: at }, severity: 1, message }], firstLine);
    }
    if (report.ended) return { status: checks.close(TESTS), items: [] };
    const message = why?.replaceAll("\\n", "\n") ?? failure ?? "Lean ended before the tests did.";
    if (!report.stop(message)) checks.add({ name: TESTS, ok: false, message });
    checks.send();
    return { status: "error", items: [] };
  }

  /**
   * Checks the text to run and gives its messages; one that is not the document's is a hidden copy. One
   * that defines `main` is then run.
   */
  async function runDocument(
    doc: Open,
    { textDocument, stdin = "", argv = [] }: ProduceParams,
    show: (items: Rendered["items"]) => void,
    run: Running,
    signal: AbortSignal,
  ): Promise<Rendered> {
    const { text, firstLine, asked, messages } = await wholeText(doc, textDocument, run, signal);
    const lines = text.split("\n").length;
    // A document Lean rejects is not run: its messages are the answer, as a compiler's would be.
    if (messages.some(isWrong)) return renderRun(messages, firstLine, lines);
    let hasMain = false;
    for (const position of mains(text)) {
      const about = { textDocument: { uri: asked.server }, position };
      hasMain = isMain(await result(ask("textDocument/hover", about, run, signal)));
      if (hasMain) break;
    }
    if (!hasMain) return renderRun(messages, firstLine, lines);

    // The messages' output, then the program's as it prints it, then all problems.
    const isOutput = (d: Diagnostic) => d.severity === INFORMATION;
    show(renderRun(messages.filter(isOutput), firstLine, lines).items);
    const output = gatherPrints((all) => show(all.map((data) => ({ kind: "text/x-ansi", data }))));
    const { print, end } = bounded(MOST_RUN, output.print);
    const name = doc.server.slice(root.length);
    const read = untilExit(text, messages);
    const failure = await program({ text: read, name, stdin, argv }, print, signal);
    end();
    output.flush();
    const problems = messages.filter((d) => !isOutput(d));
    if (failure !== undefined) {
      const after = { line: lines, character: 0 };
      problems.push({ range: { start: after, end: after }, severity: 1, message: failure });
    }
    return renderRun(problems, firstLine, lines);
  }
}
