/**
 * The Lean package's worker on a remote the site operates (the framework's D71, D99): a program
 * that speaks the package protocol on its standard input and output, and starts Lean's own
 * server as its child (languages/_remote/child.ts). The remote starts it in the session's jail as
 * the package's entry says:
 *
 *   node remote.js <dir> <server…>    `lake serve` in the Lake workspace `<dir>`, as Lean's
 *                                     editors start it; or `lean --server`
 *
 * Lean's documents are named in the jail's working directory (`PLAYGROUND_WORK`), beside the
 * workspace, never in it: the workspace is read-only, its libraries built.
 */
import { pathToFileURL } from "node:url";
import { stdioEndpoint } from "@paidia/worker";
import { adapt } from "./adapter.ts";
import { startServer } from "../_remote/child.ts";

const [dir, program, ...args] = process.argv.slice(2);
if (!dir || !program) {
  console.error("usage: remote.js <dir> <server…>");
  process.exit(2);
}
const work = process.env["PLAYGROUND_WORK"] ?? process.cwd();

adapt({
  host: stdioEndpoint(),
  server: startServer(program, args, dir),
  root: pathToFileURL(`${work}/`).href,
});
