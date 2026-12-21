/**
 * Rocq's worker on a remote the site operates (the framework's D71, D99): a program that speaks
 * the package protocol on its standard input and output, and starts rocq-lsp as its child
 * (languages/lean/child.ts). The messages are the browser package's adapter's
 * (languages/rocq/adapter.ts), so both answer alike. The remote starts it in the session's jail
 * as the package's entry says:
 *
 *   node remote.js <server…>    `coq-lsp`, the program of rocq-lsp
 *
 * The documents are named in the jail's working directory (`PLAYGROUND_WORK`), which rocq-lsp
 * takes for the root of its workspace; the libraries come from `ROCQPATH`.
 */
import { pathToFileURL } from "node:url";
import { stdioEndpoint } from "@paidia/worker";
import { startServer } from "../lean/child.ts";
import { adapt } from "../rocq/adapter.ts";

const [program, ...args] = process.argv.slice(2);
if (!program) {
  console.error("usage: remote.js <server…>");
  process.exit(2);
}
const work = process.env["PLAYGROUND_WORK"] ?? process.cwd();

adapt({
  host: stdioEndpoint(),
  server: startServer(program, args, work),
  root: pathToFileURL(`${work}/`).href,
});
