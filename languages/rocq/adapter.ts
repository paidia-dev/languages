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
 *
 * `check` gives a verdict for each theorem that the page's tests leave open, by Rocq's own word on what
 * its proof rests on (proofs.ts).
 *
 * After Stop coq-lsp has a document up to the sentence that it was at, or it would go on or compute
 * it again (`_remote/stopped.ts`); where it was at another document, once it comes to this one. Some
 * computations it never leaves: a server that says nothing for a second after Stop, or after an edit
 * of what it computes, is ended, and a new one gets the documents and what waits for an answer
 * (`restart`; not in the browser, where the page starts the worker anew).
 *
 * What one text sets does not reach another. coq-lsp begins a document with the warning settings of the
 * sentence that it ran last, in whatever text, and with `Set Warnings "+all"` it cannot begin one. So once a
 * text sets them, it runs a sentence of a document of our own (`BLANK`) before it begins another. After a text
 * that loaded a plugin it cannot do that either, nor answer about a place in another text: to go back to a state
 * without the plugin is a warning of Rocq's, by that text's settings an error. So where it fails, it first turns
 * all warnings off in the state of the text it was at (`loosen`), and is asked again. A text that is closed by
 * then cannot help: after `MOST_ATTEMPTS` another server takes the place of this one, where there can be another.
 * A document that could not be begun gets another name, as coq-lsp keeps the failure with the name. The file's
 * name is the module's, so Rocq then prints `main_2.same` for a name of the text (`Locate same.`), and a text
 * that says `main.same` itself fails.
 */
import {
  type DocumentContextParams,
  ErrorCodes,
  METHOD,
  type ProduceParams,
  PROTOCOL_VERSION,
  renameUris,
} from "@paidia/protocol";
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
  commandAt,
  from,
  NOT_CHECKED,
  position,
  reaches,
  SILENCE,
  STOP_GRACE,
  upTo,
} from "../_remote/stopped.ts";
import { Checks, secret } from "../checks.ts";
import { assumptionsOf, firstError, judge } from "./proofs.ts";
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
import { REQUIRES, requirable, type SiteTheories, thereIs } from "./site.ts";
import { before, joinRanges, type Position, type Range, stepTarget } from "./steps.ts";

type Json = Record<string, unknown>;

export interface AdapterOptions {
  /** The host's JSON-RPC messages, as text both ways. */
  host: { post(message: string): void; listen(handler: (message: string) => void): void };
  /** coq-lsp's: text to it, text or the parsed message from it. */
  server: {
    post(message: string): void;
    listen(handler: (message: unknown) => void): void;
    /** Ends it, whatever it computes, and starts another one, which knows nothing. */
    restart?(): void;
  };
  /** The directory coq-lsp takes the documents to be in, as a `file:` URI that ends with `/`. */
  root: string;
  /** What a document can require. */
  theories: SiteTheories;
  /** What the package says of a document besides Rocq. */
  notes?: (text: string) => Diagnostic[];
}

const HOST = "playground:///";
/** A place in none of the documents (the library's files), as the framework's own tools name it. */
const OUTSIDE = "playground://outside/";
/** What this worker names at `initialize`: the methods of stepping it serves (D95). */
const FEATURES = ["inspect", "steps", "viewRange"];
const START: Position = { line: 0, character: 0 };
/** The text of the document that sets nothing: a sentence, for a request to have a place. */
const BLANK = "Check Set.";
/** A text that sets warnings, and one that may change what the next document begins with: a library can too. */
const SETS = /\bWarnings\b/;
const ALTERS = /\b(?:Warnings|Require)\b/;
/** What brings coq-lsp out of the settings of a text (`loosen`). */
const LOOSE = 'Set Warnings "-all".';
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
  /** The output it asks for. */
  output?: unknown;
  /** Ends it with `reason`, and the request it made of the server. */
  end(reason: Error): void;
  serverId?: number;
}

/** A request of ours that the server has not answered. */
interface Asked {
  answer(reply: Json): void;
  /** The request. */
  message: Json;
  /** What it is about; nothing for those of `answerWaiting`. */
  about?: {
    uri: string | undefined;
    /** The place it asks about; none for the whole document (`coq/getDocument`). */
    place: Position | undefined;
    /** Asks the server the same again. */
    again(): void;
  };
  /** How often the server could not come from another text's state to the place (`askLoose`). */
  attempts?: number;
}

/** What the page's tests are called. */
const TESTS = "tests.v";

/** Whether a request waits for the whole document, so that Stop ends that too. */
const checksAll = ({ output }: Running) => output === "run" || output === "check";

/** Where one sentence of Rocq's ends and the next begins. */
const NEXT_SENTENCE = /\.\s/;
/** What a document says at the sentence where the reader stopped its check. */
const CUT = "Stopped here. Rocq checks the text from here on once it changes or runs again.";
/** What coq-lsp says of a document that it could not begin. */
const NOT_BEGUN = /^(?:Doc\.create, internal error:|Document Creation Interrupted!)/;
/** Rocq's warning as it goes back to a state without a plugin: an error only by the settings of a text. */
const LEFT_PLUGIN = /\[summary-out-of-scope\b/;
/**
 * How often a server is asked to begin one. While it checks a text that sets warnings, a sentence of that may
 * come between the two messages of `open`.
 */
const MOST_ATTEMPTS = 5;
/** What the reader is told then, or once a new server could not either. */
const CANNOT_BEGIN =
  "Rocq could not begin to check this text. Load the page again to start Rocq anew.";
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

/**
 * What coq-lsp gives in place of a goal, as a whole string of its answer, where the request came while it
 * was at a sentence that it leaves slowly, such as a `Require` of MathComp.
 */
const INTERRUPTED = '"printer interrupted!"';

/** Whether an answer is that coq-lsp could not come to the state of a place. */
const isLeft = (answer: Json) =>
  LEFT_PLUGIN.test(String((answer["error"] as Json | undefined)?.["message"]));

const isStopped = (error: unknown) => error instanceof Rpc && error.message === STOPPED;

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
 * whether the server has nothing left to check. `failed` is called when the server cannot be told of the
 * documents `uris` (its names), and says why: what waits for them ends with that, and each says it
 * at its `Require`.
 */
export function adapt({ host, server, root, theories, notes }: AdapterOptions): {
  idle(): boolean;
  failed(uris: Iterable<string>, message: string): void;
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
  /** The document that sets nothing, by its name for the server; no document of the host's gets that. */
  const blank = `${root}blank.v`;
  toHostUri.set(blank, OUTSIDE);
  const uriToServer = (s: string) => (s.startsWith(HOST) ? serverUri(s) : s);
  const uriToHost = (s: string) => (s.startsWith("file:") ? (toHostUri.get(s) ?? OUTSIDE) : s);

  const documents = new Map<string, Open>();
  /** The line where the reader's code starts in each, after the page's own (`documentContext`). */
  const firstLines = new Map<string, number>();
  /** The latest diagnostics coq-lsp published for each document, with their version. */
  const diagnostics = new Map<string, { version: number; list: Json[] }>();
  /** The hidden copies open now. */
  const copies = new Map<string, Open>();
  /** The document or copy of a name. */
  const openAs = (uri = "") => documents.get(uri) ?? copies.get(uri);
  /** The sentence that the server is at, and the document it is in, which may be a copy. */
  let at: { uri: string; place: Position } | undefined;
  /** Where the server is in each document that it has begun, nothing at the end; the one it was at last is last. */
  const visited = new Map<string, Position | undefined>();
  const visit = (uri: string, place: Position | undefined) => {
    visited.delete(uri);
    visited.set(uri, place);
  };
  /** The host's documents of which the server has only the start, each with what is said there. */
  const cuts = new Map<string, Diagnostic>();
  /** How often in a row the server could not begin a document, each time under another name. */
  const attempts = new Map<string, number>();
  /** The number after which the reader is told: a new server is asked as often as the first. */
  const mostAttempts = server.restart ? 2 * MOST_ATTEMPTS : MOST_ATTEMPTS;
  /** The answers that a document's check failed, until what is wrong with it was published. */
  const failures = new Map<number, Json>();
  /** Those whose run was stopped before the server came to them. */
  const stoppedEarly = new Set<string>();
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
  /** What coq-lsp says that it answers, once it has. */
  let provided: Json | undefined;
  /** The host's `initialize` as the server got it, for another server. */
  let initialize: Json = {};

  const send = (message: Json) => host.post(JSON.stringify({ jsonrpc: "2.0", ...message }));
  const toServer = (message: Json) => server.post(JSON.stringify(renameUris(message, uriToServer)));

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
    const message = { jsonrpc: "2.0", id, method, params };
    const uri = documentOf(params);
    // It goes to the state of the place to answer.
    if (uri !== undefined && visited.has(uri)) visit(uri, visited.get(uri));
    const reply = new Promise<Json>((answer) =>
      mine.set(id, {
        answer,
        message,
        about: {
          uri,
          place: (params as { position?: Position }).position,
          again: () => void ask(method, params).reply.then(answer),
        },
      }),
    );
    toServer(message);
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
          if (!about.place) {
            answerFailed(waiting, { about, answer }, reply);
            continue;
          }
          mine.delete(waiting);
          if (before(end, about.place)) answer({ error });
          else about.again();
        }
      };
      const params = { textDocument: { uri } };
      const message = { jsonrpc: "2.0", id, method: "coq/getDocument", params };
      mine.set(id, { answer, message });
      toServer(message);
    }
  }

  /**
   * Answers a request about a whole document that its check failed (`reply`), once an error of it was
   * published: of a document that it could not begin, coq-lsp answers first and says why afterwards.
   */
  function answerFailed(
    id: number,
    { about, answer }: Pick<Asked, "about" | "answer">,
    reply: Json,
  ): void {
    if (!isWrong(about?.uri)) {
      failures.set(id, reply);
      return;
    }
    failures.delete(id);
    mine.delete(id);
    answer(reply);
  }

  /** Whether an error of a document's text, as it is now, was published. */
  const isWrong = (uri = "") => {
    const published = diagnostics.get(uri);
    const { version = 0 } = openAs(uri) ?? {};
    return (
      published !== undefined &&
      published.version >= version &&
      published.list.some((d) => (d["severity"] ?? 1) === 1)
    );
  };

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
    const message = renameUris(raw, uriToHost) as Json;
    if (message["jsonrpc"] !== "2.0") return;
    clearTimeout(silence);
    silence = undefined;
    const id = message["id"];
    const method = message["method"];
    if (typeof method !== "string") {
      // A response. That to a request which ended meanwhile is dropped.
      if (typeof id === "number" && id < 0) {
        const asked = mine.get(id);
        if (asked && isLeft(message) && askLoose(asked)) return;
        if (asked?.about && completion(message).status === "Failed")
          answerFailed(id, asked, message);
        else {
          mine.delete(id);
          asked?.answer(message);
        }
        return;
      }
      if (!passed.delete(id as number | string)) return;
      if (id === initializeId && message["result"]) {
        const result = message["result"] as { capabilities?: Json };
        provided = result.capabilities;
        result.capabilities = {
          ...result.capabilities,
          experimental: {
            playground: { version: PROTOCOL_VERSION, features: FEATURES },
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
      const begun = openAs(uri);
      if (begun && list.some((d) => isAnothers(begun, d))) {
        const attempt = (attempts.get(uri) ?? 0) + 1;
        attempts.set(uri, attempt);
        if (attempt < mostAttempts) {
          if (attempt === MOST_ATTEMPTS) restart();
          else {
            loosen(begun, attempt);
            again(begun, known(begun), true);
          }
          return;
        }
      }
      for (const d of list) {
        const said = String(d["message"]);
        const text = NOT_BEGUN.test(said) ? CANNOT_BEGIN : plain(said);
        d["message"] = NOT_FOUND.test(text) ? `${text.trimEnd()}\n${thereIs(theories)}` : text;
      }
      if (
        sizeOf(list as unknown as Diagnostic[]) > MOST_DIAGNOSTICS ||
        list.some((d) => d["code"] === TOO_LONG)
      )
        sayEagerly(false);
      if (notes && begun) list.push(...(notes(begun.text) as unknown as Json[]));
      if (uri !== OUTSIDE) diagnostics.set(uri, { version, list });
      for (const [id, reply] of failures) {
        const asked = mine.get(id);
        if (!asked) failures.delete(id);
        else if (asked.about?.uri === uri) answerFailed(id, asked, reply);
      }
      // The host hears of its own documents, never of a hidden copy.
      const note = cuts.get(uri);
      if (documents.has(uri))
        newsOf(uri).diagnostics.push({
          ...params,
          diagnostics: [...list, ...(note ? [note] : [])],
        });
      return;
    } else if (method === "$/coq/fileProgress" && params) {
      const document = params["textDocument"] as { uri: string; version?: number };
      begin(document.uri);
      const processing = (params["processing"] as { range: Range }[] | undefined) ?? [];
      const place = processing[0]?.range.start;
      at = place && { uri: document.uri, place };
      visit(document.uri, place);
      if (place && stoppedEarly.delete(document.uri)) stopped(document.uri);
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
          at = undefined;
          for (const uri of [...busy]) checking(uri, documents.get(uri)?.version, []);
          for (const [uri, count] of attempts) if (count < mostAttempts) attempts.delete(uri);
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

  /** Whether a diagnostic of a document comes of the settings of another text. */
  const isAnothers = (doc: Open, { message, severity, range }: Json) =>
    NOT_BEGUN.test(String(message)) ||
    (severity === 1 &&
      LEFT_PLUGIN.test(String(message)) &&
      !SETS.test(upTo(doc.text, (range as Range).start)));

  // --- What the server does not come to the end of ------------------------------

  /** Whether the server has the blank document, and whether it was given a text that sets warnings. */
  let hasBlank = false;
  let isSet = false;

  /** Has the server run a sentence in the state of a document at `position`, which leaves the document as it is. */
  const runAt = (uri: string, position: Position, command: string) =>
    toServer({
      jsonrpc: "2.0",
      id: -++counter,
      method: "proof/goals",
      params: { textDocument: { uri }, position, pp_format: "Str", command },
    });

  /** Has the server run a sentence of the blank document, so that it has that one's settings. */
  const unset = () => runAt(blank, { line: 0, character: BLANK.length }, BLANK);

  /**
   * Has the server turn all warnings off in the state of a text that may have set them, before it begins `doc`
   * again: of the text it was at last, and at the next attempts of those before that. Not of all at once, as
   * coq-lsp leaves a request where others follow.
   */
  function loosen(doc: Open, attempt: number): void {
    const texts = [...visited.keys()]
      .map(openAs)
      .filter((other) => other && other !== doc && ALTERS.test(known(other)))
      .reverse();
    const last = texts[(attempt - 1) % texts.length];
    if (!last) return;
    const text = known(last);
    runAt(last.uri, visited.get(last.uri) ?? position(text, text.length), LOOSE);
  }

  /**
   * Asks again what the settings of another text kept from an answer, with those turned off, and in the end
   * another server. Whether it did.
   */
  function askLoose(asked: Asked): boolean {
    const doc = openAs(asked.about?.uri);
    const attempt = (asked.attempts ?? 0) + 1;
    if (!doc || attempt >= mostAttempts) return false;
    asked.attempts = attempt;
    if (attempt === MOST_ATTEMPTS) restart();
    else {
      loosen(doc, attempt);
      toServer(asked.message);
    }
    return true;
  }

  const opening = (uri: string, version: number, text: string) => ({
    jsonrpc: "2.0",
    method: "textDocument/didOpen",
    // The host's language is the package's id, which a site may choose; coq-lsp reads a document's
    // format from it.
    params: { textDocument: { uri, languageId: "rocq", version, text } },
  });

  /** Gives the server `message`, which has a document's `text`. */
  function tell(message: Json, text: string): void {
    const isFirst = !hasBlank && ALTERS.test(text);
    if (isFirst) {
      hasBlank = true;
      toServer(opening(blank, 1, BLANK));
    }
    isSet ||= SETS.test(text);
    toServer(message);
    // Asked about, the blank document is checked before the text.
    if (isFirst) unset();
  }

  function open({ uri, version }: Open, text: string): void {
    if (isSet) unset();
    tell(opening(uri, version, text), text);
  }

  /** Gives the server a document anew, with `text`, and under another name if `rename`. */
  function again(doc: Open, text: string, rename = false): void {
    const { uri } = doc;
    toServer({
      jsonrpc: "2.0",
      method: "textDocument/didClose",
      params: { textDocument: { uri } },
    });
    if (rename) {
      isSet = true;
      toHostUri.set(serverUri(uri), OUTSIDE);
      toServerUri.delete(uri);
    }
    if (at?.uri === uri) at = undefined;
    diagnostics.delete(uri);
    open(doc, text);
    askAgain(uri);
  }

  /** Asks again what waits about a document that the server just got: it forgets that at the end of one. */
  function askAgain(uri: string): void {
    const end = cuts.get(uri)?.range.start;
    for (const [id, { about, message, answer }] of [...mine]) {
      if (about?.uri !== uri) continue;
      failures.delete(id);
      if (end && about.place && before(end, about.place)) {
        mine.delete(id);
        answer({ error: { code: ErrorCodes.RequestFailed, message: NOT_CHECKED } });
      } else toServer(message);
    }
    const reason = new Rpc(ErrorCodes.ContentModified, "the document was opened again");
    for (const [id, about] of passed)
      if (about === uri) {
        passed.delete(id);
        failed(id, reason);
      }
  }

  /** The text of a document that the server is to have. */
  const known = (doc: Open) => {
    const cut = cuts.get(doc.uri);
    return cut ? upTo(doc.text, cut.range.start) : doc.text;
  };

  const cut = (doc: Open, place: Position) =>
    void cuts.set(doc.uri, { range: commandAt(doc.text, place), severity: 3, message: CUT });

  /**
   * The reader stopped a run about `uri`: unless its check ends now or another run asks for it. What is
   * computed for another document goes on.
   */
  function stopped(uri: string): void {
    const version = documents.get(uri)?.version;
    setTimeout(() => {
      const doc = documents.get(uri);
      if (!doc || doc.version !== version || at?.uri !== uri) return;
      if ([...running.values()].some((run) => checksAll(run) && run.uri === uri)) return;
      if (!cuts.has(uri)) {
        cut(doc, at.place);
        again(doc, known(doc));
      }
      demandWord();
    }, STOP_GRACE);
  }

  let silence: ReturnType<typeof setTimeout> | undefined;

  /** Asks the server for a word, and starts another one if it says nothing. */
  function demandWord(): void {
    if (!server.restart || silence !== undefined || passed.has(initializeId ?? "")) return;
    // It answers any request, this one with an error: there is no such method.
    toServer({ jsonrpc: "2.0", id: -++counter, method: "paidia/ping" });
    silence = setTimeout(restart, SILENCE);
  }

  /** Starts another server in the place of the one that is lost in a sentence, and tells it all again. */
  function restart(): void {
    silence = undefined;
    at = undefined;
    idle = true;
    clearTimeout(settling);
    server.restart?.();
    // It says all diagnostics after each sentence, as its options are.
    eager = true;
    toServer({ ...initialize, id: -++counter });
    toServer({ jsonrpc: "2.0", method: "initialized", params: {} });
    hasBlank = false;
    isSet = false;
    for (const doc of [...documents.values(), ...copies.values()]) {
      diagnostics.delete(doc.uri);
      open(doc, known(doc));
      askAgain(doc.uri);
    }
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
        initialize = {
          ...message,
          params: {
            ...init,
            // Its workspace, by whose `_CoqProject` it knows what else can be required.
            rootUri: root.slice(0, -1),
            workspaceFolders: [{ uri: root.slice(0, -1), name: "playground" }],
            initializationOptions: options,
          },
        };
        toServer(initialize);
        return;
      }
      case "textDocument/didOpen": {
        const td = (params as { textDocument: Open }).textDocument;
        const doc = { uri: td.uri, version: td.version, text: td.text };
        documents.set(td.uri, doc);
        sayEagerly(true);
        open(doc, doc.text);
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
        if (text === undefined) break;
        const { uri, version } = p.textDocument;
        const old = documents.get(uri)?.text ?? "";
        documents.set(uri, { uri, version, text });
        cuts.delete(uri);
        stoppedEarly.delete(uri);
        attempts.delete(uri);
        tell(message, text);
        if (at?.uri === uri && reaches(old, text, at.place, NEXT_SENTENCE)) {
          at = undefined;
          demandWord();
        }
        return;
      }
      case "textDocument/didClose": {
        const uri = (params as { textDocument: { uri: string } }).textDocument.uri;
        outdated(uri, "the document was closed");
        documents.delete(uri);
        firstLines.delete(uri);
        diagnostics.delete(uri);
        busy.delete(uri);
        news.get(uri)?.diagnostics.stop();
        news.get(uri)?.checking.stop();
        news.delete(uri);
        cuts.delete(uri);
        stoppedEarly.delete(uri);
        attempts.delete(uri);
        toServer(message);
        left(uri);
        return;
      }
      case METHOD.documentContext.name: {
        const { textDocument, firstLine } = params as unknown as DocumentContextParams;
        firstLines.set(textDocument.uri, firstLine);
        return;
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
          if (checksAll(target) && target.uri !== undefined) {
            if (at?.uri !== target.uri) stoppedEarly.add(target.uri);
            stopped(target.uri);
          }
          return;
        }
        break;
      }
      case "textDocument/completion": {
        // coq-lsp completes the names of the document.
        const here = completedHere(params as { textDocument: { uri: string }; position: Position });
        if (here) send({ id: id as number | string, result: here });
        else void afterChecking(message);
        return;
      }
      case "textDocument/hover":
      case "textDocument/definition":
        void afterChecking(message);
        return;
      case METHOD.produce.name:
      case METHOD.action.name:
      case METHOD.reset.name:
      case METHOD.release.name:
      case METHOD.step.name:
      case METHOD.inspect.name:
        void playground(method, id, params ?? {});
        return;
      case "exit":
        return;
    }
    pass(message);
  });

  /** The document `uri` is closed: the server is not to go on with a sentence of it. */
  function left(uri: string): void {
    visited.delete(uri);
    if (at?.uri !== uri) return;
    at = undefined;
    demandWord();
  }

  /**
   * What is completed without coq-lsp: the names that the site added, in a `Require`, and nothing after `/\`. There
   * coq-lsp offers the symbols that begin with a `\`, the first is chosen, and Enter would take it, though many a line
   * ends with `/\`.
   */
  function completedHere(params: { textDocument: { uri: string }; position: Position }) {
    const doc = documents.get(params.textDocument.uri);
    if (!doc) return undefined;
    const { line, character } = params.position;
    const above = doc.text.split("\n", line);
    const offset = above.reduce((sum, text) => sum + text.length + 1, 0) + character;
    if (doc.text.slice(0, offset).endsWith("/\\")) return [];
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

  /**
   * Whether coq-lsp says that it answers `method`: `hoverProvider` for `textDocument/hover`. All that is asked
   * makes it begin the sentence that it is at again, also what it does not know, so a slow one never ends.
   */
  function answers(method: string): boolean {
    if (!provided || method === "shutdown") return true;
    const [, name] = /^textDocument\/(\w+)/.exec(method) ?? [];
    return name !== undefined && Boolean(provided[`${name}Provider`]);
  }

  /** Gives the server one of the host's messages as it is. */
  function pass(message: Json): void {
    const id = message["id"] as number | string | undefined;
    const method = String(message["method"]);
    if (id !== undefined && !answers(method)) {
      failed(id, new Rpc(ErrorCodes.MethodNotFound, `unknown method ${method}`));
      return;
    }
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
    if (method === METHOD.release.name) return;
    if (id === undefined) return;
    if (method === METHOD.reset.name) {
      send({ id, result: null });
      return;
    }
    const { signal, entry } = track(id, documentOf(params));
    entry.output = params["output"];
    if (method === METHOD.produce.name)
      entry.begins = () => send({ method: METHOD.items.name, params: { request: id, items: [] } });
    try {
      const told = {
        emit: (items: unknown[]) =>
          send({ method: METHOD.items.name, params: { request: id, items } }),
        step: (step: string) =>
          send({ method: METHOD.progress.name, params: { request: id, step } }),
      };
      send({ id, result: await answer(method, params, told, entry, signal) });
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
    told: ConstructorParameters<typeof Checks>[0],
    entry: Running,
    signal: AbortSignal,
  ): Promise<unknown> {
    if (
      method !== METHOD.produce.name &&
      method !== METHOD.step.name &&
      method !== METHOD.inspect.name
    )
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
      const reply = await goals(doc, position, tagged ? "Pp" : "Str", entry, signal);
      return tagged ? goalsItems(reply, position) : renderGoals(reply);
    }
    if (output === "run") return check(doc, params as unknown as ProduceParams, entry, signal);
    if (output === "check")
      return proofs(doc, params as unknown as ProduceParams, told, entry, signal);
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

  /**
   * The goals at a place: those after the last sentence that begins before it. So at the start of a text no
   * proof is open, as before the first step, and where a step ends right before the next sentence (`-simpl.`)
   * they are those after the step.
   *
   * coq-lsp counts a sentence that begins at the place too, but only once it has checked that one, and it
   * answers as soon as it has checked up to the place. So where a sentence begins there, it is asked for the
   * goals before that one; what that sentence says is no part of them.
   *
   * Goals that it did not print are asked for again, once nothing is left to check: each request interrupts
   * the sentence that it is at, which it then checks from the start.
   */
  async function goals(
    { uri, version }: Open,
    position: Position,
    format: "Pp" | "Str",
    entry: Running,
    signal: AbortSignal,
  ): Promise<Json> {
    const params = {
      textDocument: { uri, version },
      position,
      pp_format: format,
      compact: false,
    };
    /** Its answer, with the sentence that the place is in; none where it is between two. */
    const said = async (mode?: "Prev") => {
      const reply = await call("proof/goals", { ...params, ...(mode && { mode }) }, entry, signal);
      return (reply["result"] ?? {}) as { goals?: unknown; range?: Range };
    };
    for (;;) {
      const end = cuts.get(uri)?.range.start;
      if (end && before(end, position)) throw new Rpc(ErrorCodes.RequestFailed, NOT_CHECKED);
      let result = await said();
      if (result.range && !before(result.range.start, position))
        result = { goals: (await said("Prev")).goals };
      if (!JSON.stringify(result.goals ?? null).includes(INTERRUPTED)) return { result };
      do await new Promise((resolve) => setTimeout(resolve, SETTLED));
      while (!signal.aborted && (!idle || at));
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
   * A name of the goals: a hypothesis of its goal as the goal holds it; a variable that the goal binds as such; anything else as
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
    const printed = await goals(doc, at, "Str", entry, signal);
    const local = hypothesisNamed(printed, named.goal, named.name);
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
      // No hypothesis and nothing defined: the `k` of a goal such as `forall k, k = k`.
      if (/^\S+\s+not a defined object\.$/.test(about.join("\n")))
        return { contents: "A variable bound in this goal." };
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
    copies.set(copy.uri, copy);
    open(copy, text);
    try {
      return await use(copy);
    } finally {
      toServer({
        jsonrpc: "2.0",
        method: "textDocument/didClose",
        params: { textDocument: { uri: copy.uri } },
      });
      copies.delete(copy.uri);
      attempts.delete(copy.uri);
      left(copy.uri);
      diagnostics.delete(copy.uri);
      // The copy's name for the server is free again.
      const server = toServerUri.get(copy.uri);
      toServerUri.delete(copy.uri);
      if (server !== undefined) toHostUri.delete(server);
    }
  }

  /** Checks `target` to its end and gives the diagnostics the server published for it. */
  async function checked(target: Open, entry: Running, signal: AbortSignal): Promise<Diagnostic[]> {
    // coq-lsp answers for a whole document once it checked it all, and after it published the last of its
    // diagnostics; where the check failed, `answerFailed` sees to that.
    await sentences(target, entry, signal);
    const published = diagnostics.get(target.uri);
    const list = (published && published.version >= target.version
      ? published.list
      : []) as unknown as Diagnostic[];
    if (list.some(({ message }) => message === CANNOT_BEGIN))
      throw new Rpc(ErrorCodes.RequestFailed, CANNOT_BEGIN);
    return list;
  }

  /** The text that a request is about, and where the reader's code starts in it. */
  function asked(doc: Open, { text, firstLine = 0 }: ProduceParams["textDocument"]) {
    return text === undefined
      ? { text: doc.text, firstLine: firstLines.get(doc.uri) ?? 0 }
      : { text, firstLine };
  }

  /** What coq-lsp's list of symbols has of a document that it has checked, with their lines. */
  async function declared(doc: Open, entry: Running, signal: AbortSignal) {
    const params = { textDocument: { uri: doc.uri } };
    const reply = await call("textDocument/documentSymbol", params, entry, signal);
    return ((reply["result"] ?? []) as { name: string; range: Range }[]).map(({ name, range }) => ({
      name,
      line: range.start.line,
    }));
  }

  /**
   * A verdict for each theorem that the page's tests leave open (proofs.ts); none where the reader's text has
   * an error. Rocq checks the tests alone first, after the page's hidden lines: its errors there are the page's.
   */
  async function proofs(
    doc: Open,
    params: ProduceParams,
    told: ConstructorParameters<typeof Checks>[0],
    entry: Running,
    signal: AbortSignal,
  ): Promise<{ status: "ok" | "error"; items: unknown[] }> {
    const { tests } = params;
    if (tests === undefined) return { status: "ok", items: [] };
    const own = await check(doc, params, entry, signal);
    const isDiagnostics = ({ kind }: { kind?: string }) => kind?.includes("diagnostics") ?? false;
    if (own.status === "error")
      return { status: "error", items: (own.items as { kind?: string }[]).filter(isDiagnostics) };

    const checks = new Checks(told);
    const wrong = (message: string) => {
      checks.add({ name: TESTS, ok: false, message });
      return { status: "error" as const, items: [] };
    };
    const { text, firstLine } = asked(doc, params.textDocument);
    const lines = text.split("\n");
    const before = lines
      .slice(0, firstLine)
      .map((line) => `${line}\n`)
      .join("");
    const page = `${before}${tests}\n`;
    const found = await hidden(doc, page, async (copy) => {
      entry.copy = copy.uri;
      const messages = await checked(copy, entry, signal);
      const error = firstError(messages, firstLine, Number.POSITIVE_INFINITY);
      if (error !== undefined) return { error };
      const { ranges } = await sentences(copy, entry, signal);
      const allowed = ranges.flatMap(({ start, end }) =>
        start.line < firstLine ? [] : (assumptionsOf(from(upTo(page, end), start)) ?? []),
      );
      return { allowed, symbols: await declared(copy, entry, signal) };
    });
    if (found.error !== undefined) return wrong(found.error);
    const names = (isGiven: boolean) =>
      found.symbols.filter(({ line }) => line < firstLine === isGiven).map(({ name }) => name);
    const judged = judge({
      hidden: before,
      given: names(true),
      tests,
      stated: names(false),
      allowed: found.allowed,
      text: lines.slice(firstLine).join("\n"),
      secret: secret(),
    });
    const verdicts = await hidden(doc, judged.text, async (copy) => {
      entry.copy = copy.uri;
      return judged.read(await checked(copy, entry, signal));
    });
    if ("wrong" in verdicts) return wrong(verdicts.wrong);
    for (const verdict of verdicts) checks.add(verdict);
    return { status: checks.close(TESTS), items: [] };
  }

  /**
   * Checks the whole text to run and gives what its commands printed. Of a text that is not the
   * document's the server checks a copy.
   */
  async function check(
    doc: Open,
    { textDocument }: ProduceParams,
    entry: Running,
    signal: AbortSignal,
  ): Promise<{ status: "ok" | "error"; items: unknown[] }> {
    const { text, firstLine } = asked(doc, textDocument);
    const lines = text.split("\n").length;
    stoppedEarly.delete(doc.uri);
    // The server has all of it again.
    if (text === doc.text && cuts.delete(doc.uri)) again(doc, doc.text);
    if (text === doc.text) return renderRun(await checked(doc, entry, signal), firstLine, lines);
    return hidden(doc, text, async (copy) => {
      entry.copy = copy.uri;
      return renderRun(await checked(copy, entry, signal), firstLine, lines);
    });
  }

  return {
    idle: () => idle,
    failed: (uris, message) => {
      const reason = new Rpc(ErrorCodes.RequestFailed, message);
      const about = new Set([...uris].map(uriToHost));
      for (const entry of running.values())
        if (about.has(entry.copy ?? "") || about.has(entry.uri ?? "")) entry.end(reason);
      for (const { uri, version, text } of documents.values()) {
        if (!about.has(uri)) continue;
        const start = position(text, Math.max(0, text.search(REQUIRES)));
        const end = { ...start, character: start.character + "Require".length };
        const list = [{ range: { start, end }, severity: 1, message }];
        newsOf(uri).diagnostics.push({ uri, version, diagnostics: list });
      }
    },
  };
}
