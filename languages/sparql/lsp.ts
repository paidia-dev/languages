/**
 * The editor's worker of the SPARQL package: qlue-ls, a language server for SPARQL, as it is. For the names
 * in the data it asks an endpoint on the network. Here Oxigraph in this worker answers in its place, over
 * the data beside the query, so nothing leaves the page. The reader's query itself is never run here.
 */
import initOxigraph, { type Quad, type Store } from "oxigraph/web.js";
import {
  type Diagnostic,
  type Requests,
  serve,
  type Server,
  type TextDocument,
} from "@paidia/worker";
import initQlue, { init_language_server, listen } from "qlue-ls";
import { type Answer, withoutNulls } from "../answers.ts";
import { inFile } from "../beside.ts";
import { type Data, dataOf, load, Names, turtle } from "./data.ts";

/** The address that the server asks. No host has such a name, and `endpoint` answers. */
const DATA = "https://data.invalid/";

/** What the server asks for completion: each name that fits the place, those used most first. */
const names = (pattern: string) => `{% include "prefix_declarations" %}
SELECT ?qls_entity (COUNT(*) AS ?qls_count) WHERE {
  ${pattern}
  {% if search_term_uncompressed %}
    FILTER(STRSTARTS(STR(?qls_entity), "{{ search_term_uncompressed }}"))
  {% elif search_term %}
    FILTER(CONTAINS(LCASE(STR(?qls_entity)), LCASE("{{ search_term | split(pat=":") | last }}")))
  {% endif %}
} GROUP BY ?qls_entity ORDER BY DESC(?qls_count) ?qls_entity LIMIT {{ limit }}`;
const fitting = names("{{ context }} {{ local_context }}");
const any = names("{{ local_context }}");
const QUERIES = {
  subjectCompletion: names("?qls_entity ?p ?o"),
  predicateCompletionContextSensitive: fitting,
  predicateCompletionContextInsensitive: any,
  objectCompletionContextSensitive: fitting,
  objectCompletionContextInsensitive: any,
  valuesCompletionContextSensitive: fitting,
  valuesCompletionContextInsensitive: any,
  hover: `{% include "prefix_declarations" %}
CONSTRUCT { ?s ?p ?o } WHERE { ?s ?p ?o FILTER({{ entity }} IN (?s, ?p, ?o)) } LIMIT 12`,
};

/** The data of the document that was asked about last. */
let current: { data: Data; store: Store; names: Names } | undefined;

/** The endpoint: an answer in JSON. A graph, which only a hover asks for, becomes its Turtle. */
async function endpoint(request: Request): Promise<Response> {
  const query = await request.text();
  const { store, names } = current as NonNullable<typeof current>;
  if (!query.includes("CONSTRUCT"))
    return new Response(store.query(query, { results_format: "json" }));
  const quads = store.query(query) as Quad[];
  const text = turtle(quads, names).replace(/^@prefix .*\n+/gm, "");
  const value = `\`\`\`sparql\n${text}\`\`\``;
  const bindings = quads.length > 0 ? [{ qls_label: { type: "literal", value } }] : [];
  return Response.json({ head: { vars: ["qls_label"] }, results: { bindings } });
}

const { readable, writable } = new TransformStream<string, string>();
const sender = writable.getWriter();
const waiting = new Map<number, (result: unknown) => void>();
let count = 0;

function tell(method: string, params: object, id?: number): void {
  void sender.write(JSON.stringify({ jsonrpc: "2.0", method, params, ...(id ? { id } : {}) }));
}
/** The answer to a request, and nothing if it failed: at some places the server has none. */
function ask<T>(method: string, params: object): Promise<T | null> {
  const id = ++count;
  tell(method, params, id);
  return new Promise((resolve) => waiting.set(id, (result) => resolve(result as T | null)));
}

/** The last question. The next one waits for it, as `current` is one document's. */
let turn: Promise<unknown> = Promise.resolve();
/** The texts that the server has. */
const open = new Map<string, string>();

/** Asks about a document in its present text, with its data. */
function about<T>(document: TextDocument, question: () => Promise<T>): Promise<T> {
  const answer = turn.then(async () => {
    const { uri, text, files } = document;
    const data = dataOf(files);
    if (current?.data !== data) {
      const good = data.mistakes.size > 0 ? dataOf([]) : data;
      current = { data, store: load(good), names: new Names(good) };
      const prefixMap = Object.fromEntries(current.names.prefixes);
      const backend = { name: "data", url: DATA, requestMethod: "POST", default: true };
      await ask("qlueLs/addBackend", { ...backend, prefixMap, queries: QUERIES });
    }
    const known = open.get(uri);
    open.set(uri, text);
    if (known === undefined) {
      const textDocument = { uri, languageId: "sparql", version: 1, text };
      tell("textDocument/didOpen", { textDocument });
    } else if (known !== text) {
      const textDocument = { uri, version: 1 };
      tell("textDocument/didChange", { textDocument, contentChanges: [{ text }] });
    }
    return question();
  });
  turn = answer.catch(() => {});
  return answer;
}

/** A request that the server answers itself. */
const passed =
  <M extends keyof Requests>(method: M) =>
  (params: object, _signal: AbortSignal, document: TextDocument): Promise<Answer<M>> =>
    about(document, async () => withoutNulls(await ask<Answer<M>>(method, params)) as Answer<M>);

async function start(): Promise<Server> {
  await Promise.all([
    initOxigraph({ module_or_path: fetch("oxigraph.wasm") }),
    initQlue({ module_or_path: fetch("qlue-ls.wasm") }),
  ]);
  const network = self.fetch;
  self.fetch = (request, options) =>
    request instanceof Request && request.url === DATA
      ? endpoint(request)
      : network(request, options);
  const answers = new WritableStream<string>({
    write(message) {
      const { id, result = null } = JSON.parse(message) as { id?: number; result?: unknown };
      if (id === undefined) return;
      waiting.get(id)?.(result);
      waiting.delete(id);
    },
  });
  void listen(init_language_server(answers.getWriter()), readable.getReader());
  const completion = { completionItem: { snippetSupport: true } };
  const told = await ask<{
    capabilities: Record<string, unknown>;
    serverInfo: { version: string };
  }>("initialize", { processId: null, capabilities: { textDocument: { completion } } });
  tell("initialized", {});
  if (!told) throw new Error("qlue-ls did not start");
  const { completionProvider, semanticTokensProvider } = told.capabilities;
  return {
    name: "qlue-ls",
    version: told.serverInfo.version,
    capabilities: { completionProvider, semanticTokensProvider },
    diagnose: async (document) => {
      const { uri, files } = document;
      const wrong = [...dataOf(files).mistakes].map(([name, mistake]) =>
        inFile(document, name, /(?!)/, [mistake], "oxigraph"),
      );
      const found = await about(document, () =>
        ask<{ items: Diagnostic[] }>("textDocument/diagnostic", { textDocument: { uri } }),
      );
      const said = withoutNulls(found?.items ?? []);
      return [...wrong, ...said.map((d) => ({ ...d, message: d.message.trim() }))];
    },
    hover: async (document, position) => {
      const { uri } = document;
      const found = await about(document, () =>
        ask<{ contents: { value: string } }>("textDocument/hover", {
          textDocument: { uri },
          position,
        }),
      );
      return found?.contents.value || null;
    },
    completion: async (document, position) => {
      const { uri } = document;
      const context = { triggerKind: 1 };
      const found = await about(document, () =>
        ask<{ items: object[] }>("textDocument/completion", {
          textDocument: { uri },
          position,
          context,
        }),
      );
      // `command` and `data` are for the server's own editor.
      return (found?.items ?? []).map((item) => {
        const { command: _, data: __, ...rest } = item as Record<string, never>;
        return withoutNulls(rest) as never;
      });
    },
    requests: {
      "textDocument/formatting": passed("textDocument/formatting"),
      "textDocument/codeAction": passed("textDocument/codeAction"),
      "textDocument/rename": passed("textDocument/rename"),
      "textDocument/references": passed("textDocument/references"),
      "textDocument/documentHighlight": passed("textDocument/documentHighlight"),
      "textDocument/foldingRange": passed("textDocument/foldingRange"),
      "textDocument/semanticTokens/full": passed("textDocument/semanticTokens/full"),
    },
  };
}

serve(start());
