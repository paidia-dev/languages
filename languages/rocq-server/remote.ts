/**
 * Rocq's worker on a remote the site operates (the framework's D71, D99): a program that speaks
 * the package protocol on its standard input and output, and starts rocq-lsp as its child
 * (languages/_remote/child.ts). The messages are the browser package's adapter's
 * (languages/rocq/adapter.ts), so both answer alike. The remote starts it in the session's jail
 * as the package's entry says:
 *
 *   node remote.js <server…>    `coq-lsp`, the program of rocq-lsp
 *
 * The documents are named in the jail's working directory (`PLAYGROUND_WORK`), which rocq-lsp
 * takes for the root of its workspace; the libraries come from `ROCQPATH`. What the site added to
 * them is listed in the file that `PAIDIA_LIBRARIES` names (./libraries.ts).
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { stdioEndpoint } from "@paidia/worker";
import { startServer } from "../_remote/child.ts";
import type { Library } from "../libraries.ts";
import { adapt } from "../rocq/adapter.ts";
import { OUTPUTS } from "../rocq/outputs.ts";
import { theoriesOf } from "../rocq/site.ts";

/** Longer than in the browser, as MathComp takes to load (rocq-server.nix says the same). */
const TIMEOUT_MS = 120_000;

const [program, ...args] = process.argv.slice(2);
if (!program) {
  console.error("usage: remote.js <server…>");
  process.exit(2);
}
const work = process.env["PLAYGROUND_WORK"] ?? process.cwd();
const listed = process.env["PAIDIA_LIBRARIES"];
const libraries = listed ? (JSON.parse(readFileSync(listed, "utf8")) as Library[]) : [];
// Of those that were compiled for this package, `libraries/<name>/` has the files.
const compiled = new Set(
  libraries.flatMap((l) => l.files).map((file) => file.split("/").slice(0, 2).join("/")),
);
process.env["ROCQPATH"] = [
  process.env["ROCQPATH"],
  ...[...compiled].map((directory) => join(dirname(listed ?? ""), directory)),
]
  .filter(Boolean)
  .join(":");

adapt({
  host: stdioEndpoint(),
  server: startServer(program, args, work),
  root: pathToFileURL(`${work}/`).href,
  outputs: OUTPUTS.map((output) => ({ ...output, timeoutMs: TIMEOUT_MS })),
  theories: theoriesOf(["Stdlib", "mathcomp"], libraries),
});
