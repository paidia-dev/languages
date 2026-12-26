/**
 * `window.harness`, the API of the framework's e2e harness page
 * (`packages.test-harness` of Paidia, built from its
 * `tests/pages/harness.ts`), as the specs here call it: a package's engine
 * loaded through the real core, an editor for a document of it, the
 * outputs a document produces, and a whole playground.
 */
import type { Engine } from "@paidia/core/testing/node";
import type { Item } from "@paidia/protocol";

type Produced = Awaited<ReturnType<Engine["produce"]>>;
type Acted = Awaited<ReturnType<Engine["action"]>>;

interface Position {
  line: number;
  character: number;
}

interface Harness {
  /** Loads a package's engine; `jsFallback` fails every probe, `brokenWasm` serves broken modules. */
  load(
    id: string,
    options?: { jsFallback?: boolean; brokenWasm?: boolean },
  ): Promise<Engine["download"]>;
  /** Starts the engine and its language server. */
  activate(id: string): Promise<Engine["state"]>;
  /** Opens a document in the language server. */
  open(id: string, uri: string, text: string): void;
  /**
   * An output's result: a run, or with a position an output on demand there; `input` is what goes with
   * a run besides the document.
   */
  run(
    id: string,
    uri: string,
    output?: string,
    at?: Position,
    input?: Pick<Parameters<Engine["produce"]>[0], "stdin" | "argv" | "tests">,
  ): Promise<{ streamed: Item[]; result: Produced }>;
  /** A button an item offered, pressed. */
  action(
    id: string,
    uri: string,
    output: string,
    item: string,
    action: string,
    args?: unknown,
  ): Promise<{ streamed: Item[]; result: Acted }>;
  /** An editor for a document of the package, connected to its language server. */
  editor(id: string, uri: string, text: string): Promise<boolean>;
  /**
   * A whole playground (`createPlayground`) drawn in a new `#<host>`, as the element draws one; with
   * `remote`, run on the remote that the test server names.
   */
  playground(
    id: string,
    host: string,
    options?: { code?: string; remote?: boolean },
  ): Promise<void>;
  /** Gives the playground in `#<host>` other code, or a page's tests. */
  update(host: string, changes: { code?: string; tests?: string }): void;
  /** The server's hover for a position of an open document, as the editor asks. */
  hover(id: string, uri: string, line: number, character: number): Promise<unknown>;
  state(id: string): Engine["state"];
}

declare global {
  interface Window {
    harness: Harness;
  }
}
