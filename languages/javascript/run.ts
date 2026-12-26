/**
 * The run worker of the JavaScript package: serves the `run` output, and `check`, the page's tests
 * (./check.ts). TypeScript 6's `transpileModule` (typescript.js, loaded as a script; ./transpile.ts) reads the
 * document for its syntax errors and gives the module to run (./execute.ts: its output, its end, its
 * workers). A program that has a syntax error does not run: the status is `error` with its
 * diagnostics.
 */
import type * as TS from "typescript";
import { serve, type Server } from "@paidia/worker";
import { check } from "./check.ts";
import { run } from "./execute.ts";
import { type SiteModules, siteModules } from "./library.ts";
import { javascript } from "./transpile.ts";

importScripts("typescript.js");
const ts = (globalThis as unknown as { ts: typeof TS }).ts;

const language = javascript(ts);

async function start(prelude: string, site: SiteModules): Promise<Server> {
  return {
    name: "javascript",
    version: ts.version,
    produce: {
      run: (ctx) => run(ctx, language, prelude, site),
      check: (ctx) => check(ctx, language, prelude, site),
    },
  };
}

serve(
  Promise.all([fetch("worker-prelude.js").then((r) => r.text()), siteModules()]).then(
    ([prelude, site]) => start(prelude, site),
  ),
);
