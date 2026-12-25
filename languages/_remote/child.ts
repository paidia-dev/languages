/**
 * A native language server as the child process of a package's worker on a remote (the
 * framework's D71, D99), for an adapter to talk to: LSP's framing on its standard input and
 * output, its standard error the remote's log. The worker ends when its input does, or when the
 * server ends by itself. Lean's and Rocq's workers start theirs with it.
 */
import { spawn } from "node:child_process";
import type { Readable } from "node:stream";
import { encodeFrame, ErrorCodes } from "@paidia/protocol";
import { TOO_LONG } from "./messages.ts";

const MIB = 1024 * 1024;

/**
 * The largest message of the server's that is read. It is far over what a remote passes on
 * (4 MiB): the adapter makes a page's answer from it.
 */
const MAX_BYTES = 64 * MIB;

/** The longest header of a frame: two short lines. */
const MAX_HEADER_BYTES = 1024;

/** How much of a message over the limit is kept, at its start and its end: what it was about. */
const KEPT_BYTES = 4096;

export interface ChildServer {
  post(message: string): void;
  listen(handler: (message: string) => void): void;
  /** Ends the server, whatever it computes, and starts another one. */
  restart(): void;
}

/** How much of what the server writes to its standard error in a minute goes to the log. */
const LOGGED_BYTES = 64 * 1024;

/**
 * Copies the server's standard error to the log, a bounded part of it: when its stack overflows, Lean
 * writes a line for each call, seven megabytes.
 */
function log(stream: Readable, heard: (text: string) => void): void {
  let left = LOGGED_BYTES;
  setInterval(() => {
    left = LOGGED_BYTES;
  }, 60_000).unref();
  stream.on("data", (chunk: Buffer) => {
    heard(chunk.toString("latin1"));
    process.stderr.write(chunk.subarray(0, left));
    if (left > 0 && chunk.length > left)
      console.error("\n[what the server writes further in this minute is not logged]");
    left = Math.max(0, left - chunk.length);
  });
}

/**
 * Reads LSP's frames from the chunks it is given and hands on each message. A message over `most`
 * bytes is not kept: `standIn` gives what takes its place.
 */
export function frames(most: number, handler: (message: string) => void): (chunk: Buffer) => void {
  let header = Buffer.alloc(0);
  let parts: Buffer[] = [];
  /** The bytes of the message being read, and those still to come. */
  let size = 0;
  let left = 0;
  return (chunk) => {
    let rest = chunk;
    while (rest.length > 0) {
      if (left === 0) {
        header = Buffer.concat([header, rest]);
        const end = header.indexOf("\r\n\r\n");
        const length = /^content-length: *(\d+)\r?$/im.exec(header.toString("latin1", 0, end));
        if (end < 0 && header.length <= MAX_HEADER_BYTES) return;
        if (end < 0 || !length) throw new Error("no header of a message");
        size = Number(length[1]);
        left = size;
        rest = header.subarray(end + 4);
        header = Buffer.alloc(0);
        parts = [];
        continue;
      }
      const part = rest.subarray(0, left);
      rest = rest.subarray(left);
      left -= part.length;
      parts.push(part);
      if (size > most) {
        const kept = Buffer.concat(parts);
        parts =
          kept.length <= 2 * KEPT_BYTES
            ? [kept]
            : [kept.subarray(0, KEPT_BYTES), kept.subarray(-KEPT_BYTES)];
      }
      if (left > 0) continue;
      const text = Buffer.concat(parts).toString();
      const message = size > most ? standIn(text, size, most) : text;
      if (message !== undefined) handler(message);
    }
  };
}

/**
 * What takes the place of a message that is too large, from its start and its end (`ends`): an
 * answer becomes an error, a document's diagnostics become one that says so, and anything else
 * (progress, a log line) is left out.
 */
function standIn(ends: string, size: number, most: number): string | undefined {
  const mib = (bytes: number) => Math.ceil(bytes / MIB);
  const message = `The language server answered with ${mib(size)} MiB; at most ${mib(most)} MiB is read.`;
  console.error(message);
  const field = (pattern: RegExp) => pattern.exec(ends)?.[1];
  const id = field(/^\{(?:"jsonrpc":"2\.0",)?"id":(-?\d+|"[^"\\]*")/);
  if (id !== undefined)
    return `{"jsonrpc":"2.0","id":${id},"error":${JSON.stringify({ code: ErrorCodes.InternalError, message })}}`;
  const uri = field(/"uri":"(file:[^"\\]*)"/);
  if (uri === undefined || !ends.includes('"textDocument/publishDiagnostics"')) return undefined;
  const version = field(/"version":(\d+)/);
  const start = { line: 0, character: 0 };
  return JSON.stringify({
    jsonrpc: "2.0",
    method: "textDocument/publishDiagnostics",
    params: {
      uri,
      ...(version === undefined ? {} : { version: Number(version) }),
      diagnostics: [{ range: { start, end: start }, severity: 1, code: TOO_LONG, message }],
    },
  });
}

/**
 * Starts `program` in `cwd`, and ties the lives of the two processes together. `heard` is given what the
 * server writes to its standard error, all of it.
 */
export function startServer(
  program: string,
  args: readonly string[],
  cwd: string,
  heard: (text: string) => void = () => {},
): ChildServer {
  let handler: (message: string) => void = () => {};
  function start() {
    const child = spawn(program, args, { cwd });
    log(child.stderr, heard);
    // What is written to a server that has just ended is lost with it.
    child.stdin.on("error", () => {});
    child.stdout.on(
      "data",
      frames(MAX_BYTES, (message) => {
        if (child === current) handler(message);
      }),
    );
    // It ends with 0 after the host's `shutdown` and `exit`; anything else is a failure.
    child.on("exit", (code, signal) => {
      if (child !== current) return;
      if (code !== 0) console.error(`${program} ended (${signal ?? code})`);
      process.exit(code === 0 ? 0 : 1);
    });
    child.on("error", (error) => {
      console.error(`${program}: ${error.message}`);
      process.exit(3);
    });
    return child;
  }
  let current = start();
  process.stdin.on("end", () => {
    current.kill();
    process.exit(0);
  });
  return {
    post: (message) => {
      current.stdin.write(encodeFrame(message));
    },
    listen: (given) => {
      handler = given;
    },
    restart: () => {
      const last = current;
      current = start();
      last.kill("SIGKILL");
    },
  };
}
