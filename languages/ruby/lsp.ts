/**
 * The language worker of the Ruby package: Ruby itself (ruby.wasm) stays in it and answers through
 * ./server.rb. Its own parser, Prism, checks the text, so a syntax error is exactly the one a run
 * would report; hover and completion come from TypeProf and RBS, which load after the first check.
 * They know the libraries a site added too (./site.ts), and a `require` that finds nothing among
 * those is a warning.
 *
 * TypeProf's own messages are not shown as diagnostics: it reports errors in correct programs (a
 * `Struct.new` with a block, `-n` on a value it has no type for).
 *
 * The run worker is a separate one (./run.ts), so that a program that never ends restarts the
 * runner and not the editor.
 */
import { type CompletionItem, type Diagnostic, serve } from "@paidia/worker";
import type { Bundle } from "./engine.ts";
import SERVER from "./server.rb?raw";
import { startServer } from "./server.ts";
import { loadSite } from "./site.ts";

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

const json = <T>(path: string) => fetch(path).then((r) => r.json() as Promise<T>);

async function start() {
  const [bytes, library, site] = await Promise.all([
    fetch("ruby.wasm").then((r) => r.arrayBuffer()),
    json<Bundle>("ruby-lib.json"),
    loadSite(),
  ]);
  const ruby = startServer({
    module: await WebAssembly.compile(bytes),
    script: SERVER,
    library,
    site,
    types: () => Promise.all([json<Bundle>("ruby-types.json"), json<Bundle>("ruby-docs.json")]),
  });

  let warm = false;
  serve({
    name: "ruby",
    version: ruby.call("version") as string,
    capabilities: { completionProvider: { triggerCharacters: [".", ":", "@", "$"] } },
    diagnose: (document) => {
      if (!warm) {
        warm = true;
        setTimeout(() => ruby.typed("version").catch((error) => console.warn(error)), 200);
      }
      return ruby.call("diagnose", document.text, site.there) as Diagnostic[];
    },
    hover: (document, { line, character }) => {
      const at = [document.text, line, character];
      const answer = ruby.typed("hover", ...at) as Promise<string | null>;
      if (ruby.ready()) return answer;
      const name = ruby.call("name_at", ...at) as string | null;
      if (name === null) return null;
      // The editor waits 30 s at most, and shows nothing of an answer that comes later.
      const loading = `\`${name}\`: the types are loading, try again in a few seconds.`;
      return Promise.race([answer, new Promise<string>((done) => setTimeout(done, 1500, loading))]);
    },
    completion: async (document, { line, character }) => {
      const found = await ruby.typed("complete", document.text, line, character);
      return (found as [string, number, string | null][]).map(
        ([label, kind, detail]): CompletionItem => ({
          label,
          kind,
          ...(detail === null ? {} : { detail }),
        }),
      );
    },
  });
}

world.starting(start());
