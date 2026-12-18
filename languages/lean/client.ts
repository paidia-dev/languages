/**
 * A host for the Lean package's checks: starts the worker as a remote would (its entry's command,
 * `{engine}` the package's directory, in an empty working directory) and speaks the package
 * protocol to it on stdio. The conformance kit runs the package through a real remote
 * (`lean-conformance`); this drives what the kit does not ask: goals and their tags, a tag's
 * detail, input, and the native oracle (verify.ts).
 */
import { type ChildProcess, spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { encodeFrame, FrameDecoder } from "@paidia/protocol";

type Json = Record<string, unknown>;

/** A worker's entry in `remote.json` (the framework's `RemoteWorker`), as far as it is read here. */
export interface Entry {
  command: string[];
  env?: Record<string, string>;
}

export interface Client {
  request(method: string, params: unknown, timeoutMs?: number): Promise<Json>;
  notify(method: string, params: unknown): void;
  /** Every notification the worker sent so far, in order. */
  notifications: Json[];
  close(): Promise<void>;
}

/** Starts `entry` for the package in `dir` and initializes it as a host that shows `kinds`. */
export async function start(
  dir: string,
  entry: Entry,
  host: { kinds: string[]; features: string[] },
): Promise<Client & { capabilities: Json }> {
  const work = await mkdtemp(join(tmpdir(), "lean-check-"));
  const [program, ...args] = entry.command.map((a) => a.replaceAll("{engine}", dir));
  if (!program) throw new Error("the entry has no command");
  const child: ChildProcess = spawn(program, args, {
    cwd: work,
    env: { ...entry.env, PLAYGROUND_WORK: work, PATH: process.env["PATH"] ?? "" },
    stdio: ["pipe", "pipe", "inherit"],
  });
  const pending = new Map<number, (reply: Json) => void>();
  const notifications: Json[] = [];
  let next = 0;
  const decoder = new FrameDecoder(64 * 1024 * 1024);
  child.stdout?.on("data", (chunk: Uint8Array) => {
    for (const text of decoder.push(chunk)) {
      const message = JSON.parse(text) as Json;
      const id = message["id"];
      if (typeof message["method"] === "string") {
        if (id !== undefined) send({ id, result: null });
        else notifications.push(message);
      } else if (typeof id === "number") {
        pending.get(id)?.(message);
        pending.delete(id);
      }
    }
  });
  const ended = new Promise<void>((resolve) => child.on("exit", () => resolve()));
  const send = (message: Json) =>
    child.stdin?.write(encodeFrame(JSON.stringify({ jsonrpc: "2.0", ...message })));
  const request = (method: string, params: unknown, timeoutMs = 300_000) =>
    new Promise<Json>((resolve, reject) => {
      const id = ++next;
      const timer = setTimeout(() => reject(new Error(`${method}: no answer`)), timeoutMs);
      pending.set(id, (reply) => {
        clearTimeout(timer);
        resolve(reply);
      });
      send({ id, method, params });
    });
  const notify = (method: string, params: unknown) => send({ method, params });
  const init = await request("initialize", {
    processId: null,
    rootUri: null,
    capabilities: { experimental: { playground: { version: 1, ...host } } },
  });
  notify("initialized", {});
  const capabilities = ((init["result"] as Json | undefined)?.["capabilities"] ?? {}) as Json;
  return {
    capabilities,
    request,
    notify,
    notifications,
    close: async () => {
      child.stdin?.end();
      await Promise.race([ended, new Promise((r) => setTimeout(r, 5000))]);
      child.kill("SIGKILL");
      await rm(work, { recursive: true, force: true });
    },
  };
}
