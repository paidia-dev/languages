/**
 * A native language server as the child process of a package's worker on a remote (the
 * framework's D71, D99), for an adapter to talk to: LSP's framing on its standard input and
 * output, its standard error the remote's log. The worker ends when its input does, or when the
 * server does. Lean's and Rocq's workers start theirs with it.
 */
import { spawn } from "node:child_process";
import { encodeFrame, FrameDecoder } from "@paidia/protocol";

/** The largest message either side takes: the host's own cap (the framework's protocol §3.1). */
const MAX_BYTES = 16 * 1024 * 1024;

export interface ChildServer {
  post(message: string): void;
  listen(handler: (message: string) => void): void;
}

/** Starts `program` in `cwd`, and ties the lives of the two processes together. */
export function startServer(program: string, args: readonly string[], cwd: string): ChildServer {
  const child = spawn(program, args, { cwd, stdio: ["pipe", "pipe", "inherit"] });
  // It ends with 0 after the host's `shutdown` and `exit`; anything else is a failure.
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
  return {
    post: (message) => {
      child.stdin.write(encodeFrame(message));
    },
    listen: (handler) => {
      const decoder = new FrameDecoder(MAX_BYTES);
      child.stdout.on("data", (chunk: Uint8Array) => {
        for (const message of decoder.push(chunk)) handler(message);
      });
    },
  };
}
