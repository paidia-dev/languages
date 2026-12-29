/** Vite's `?raw` import: the file's text. */
declare module "*.ttl?raw" {
  const text: string;
  export default text;
}

/** What the package uses of its two libraries. modules/languages/sparql.nix fetches them, and build.ts bundles them. */
declare module "oxigraph/web.js" {
  export interface Term {
    termType: "NamedNode" | "BlankNode" | "Literal" | "DefaultGraph" | "Quad";
    value: string;
    language: string;
    datatype: Term;
    subject: Term;
    predicate: Term;
    object: Term;
  }
  export interface Quad extends Term {
    graph: Term;
  }
  export class Store {
    load(text: string, options: { format: string }): void;
    match(): Quad[];
    /** With a format, the answer as text in it. */
    query(query: string, options: { results_format: string }): string;
    query(query: string): boolean | Map<string, Term>[] | Quad[];
    update(update: string): void;
  }
  export function parse(text: string, options: { format: string }): Quad[];
  export default function init(options: { module_or_path: Promise<Response> }): Promise<unknown>;
}

declare module "qlue-ls" {
  export type Server = object;
  /** Each message is JSON. */
  export function init_language_server(writer: WritableStreamDefaultWriter<string>): Server;
  /** Answers the messages in turn, until the stream ends. */
  export function listen(
    server: Server,
    reader: ReadableStreamDefaultReader<string>,
  ): Promise<void>;
  export default function init(options: { module_or_path: Promise<Response> }): Promise<unknown>;
}
