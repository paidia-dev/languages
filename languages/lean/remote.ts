/**
 * The Lean package's worker on a remote the site operates (the framework's D71, D99): a program
 * that speaks the package protocol on its standard input and output, and starts Lean's own
 * server as its child (languages/_remote/child.ts). The remote starts it in the session's jail as
 * the package's entry says:
 *
 *   node remote.js <dir> <server…>    `lake serve` in the Lake workspace `<dir>`, as Lean's
 *                                     editors start it; or `lean --server`
 *
 * Lean's documents are named in the jail's working directory (`PAIDIA_WORK`), beside the
 * workspace, never in it: the workspace is read-only, its libraries built. A program runs there too,
 * and a page's proofs are judged there (program.ts), by the `lean` beside the server's program. `LEAN_PATH` has the
 * packages that the site added, and the file that `PAIDIA_LIBRARIES` names lists them with the
 * site's own modules, which are beside it (./libraries.ts).
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { stdioEndpoint } from "@paidia/worker";
import type { Library } from "../libraries.ts";
import { adapt } from "./adapter.ts";
import { judges, programs } from "./program.ts";
import { overflows } from "./run.ts";
import { startServer } from "../_remote/child.ts";

const [dir, program, ...args] = process.argv.slice(2);
if (!dir || !program) {
  console.error("usage: remote.js <dir> <server…>");
  process.exit(2);
}
const work = process.env["PAIDIA_WORK"] ?? process.cwd();
const listed = process.env["PAIDIA_LIBRARIES"];
const libraries = listed ? (JSON.parse(readFileSync(listed, "utf8")) as Library[]) : [];
// Of the site's own code, `libraries/<name>/` has the files.
const compiled = new Set(
  libraries.flatMap((l) => l.files).map((file) => file.split("/").slice(0, 2).join("/")),
);
process.env["LEAN_PATH"] = [
  process.env["LEAN_PATH"],
  ...[...compiled].map((directory) => join(dirname(listed ?? ""), directory)),
]
  .filter(Boolean)
  .join(":");

// A session's end begins with this signal. The programs that run end with the process (program.ts).
process.once("SIGTERM", () => process.exit(143));

// `lake` starts the `lean` beside it.
const lean = join(dirname(program), "lean");

let overflowed = () => {};
adapt({
  host: stdioEndpoint(),
  server: startServer(
    program,
    args,
    dir,
    overflows(() => overflowed()),
  ),
  onOverflow: (handler) => {
    overflowed = handler;
  },
  root: pathToFileURL(`${work}/`).href,
  program: programs(lean, work),
  judge: judges(lean, work),
  libraries,
});
