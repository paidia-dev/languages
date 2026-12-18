/**
 * The Lean package's worker on a remote the site operates (the framework's D71, D99): a program
 * that speaks the package protocol on its standard input and output, and starts Lean's own
 * server as its child. The remote starts it in the session's jail as the package's entry says:
 *
 *   node remote.js <dir> <server…>    `lake serve` in the Lake workspace `<dir>`, as Lean's
 *                                     editors start it; or `lean --server`
 *
 * Lean's documents are named in the jail's working directory (`PLAYGROUND_WORK`), beside the
 * workspace, never in it: the workspace is read-only, its libraries built. Lean's standard error
 * is the remote's log. The worker ends when its input does, or when Lean does.
 */
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
import { encodeFrame, FrameDecoder } from "@paidia/protocol";
import { stdioEndpoint } from "@paidia/worker";
import { adapt } from "./adapter.ts";

/** The largest message either side takes: the host's own cap (the framework's protocol §3.1). */
const MAX_BYTES = 16 * 1024 * 1024;

const [dir, program, ...args] = process.argv.slice(2);
if (!dir || !program) {
  console.error("usage: remote.js <dir> <server…>");
  process.exit(2);
}
const work = process.env["PLAYGROUND_WORK"] ?? process.cwd();

const child = spawn(program, args, { cwd: dir, stdio: ["pipe", "pipe", "inherit"] });
// Lean ends with 0 after the host's `shutdown` and `exit`; anything else is a failure.
child.on("exit", (code, signal) => {
  if (code !== 0) console.error(`${program} ended (${signal ?? code})`);
  process.exit(code === 0 ? 0 : 1);
});
child.on("error", (error) => {
  console.error(`${program}: ${error.message}`);
  process.exit(3);
});
process.stdin.on("end", () => {
  child.kill();
  process.exit(0);
});

adapt({
  host: stdioEndpoint(),
  server: {
    post: (message) => {
      child.stdin.write(encodeFrame(message));
    },
    listen: (handler) => {
      const decoder = new FrameDecoder(MAX_BYTES);
      child.stdout.on("data", (chunk: Uint8Array) => {
        for (const message of decoder.push(chunk)) handler(message);
      });
    },
  },
  root: pathToFileURL(`${work}/`).href,
});
