/**
 * A remote on loopback for the packages that run on one (docs/plan.md L23, L46): the framework's
 * `paidia-remote` over a directory of engines, with the jail that contains nothing (`unsafe-process`).
 * A site's operator runs the same program with a jail.
 *
 * A language's own check gives `remote` to `startPackage(dir, { remote })`, a browser test to
 * `startTestServer({ remote })`. The server is a program that is started, never a library that is
 * imported: its licence is AGPL-3.0-or-later. Two environment variables name what Nix built
 * (modules/dev/remote.nix):
 *
 *   PAIDIA_REMOTE    the program `paidia-remote` (the framework's package `remote`)
 *   PAIDIA_ENGINES   the engines directory (`lib.mkRemoteEngines`)
 */
import { spawn } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import { signRemoteTicket } from "@paidia/protocol";

export interface LoopbackRemote {
  /** What `startPackage` and `startTestServer` take: its URL, and a fresh ticket a connection. */
  remote: { url: string; ticket: () => Promise<string> };
  /** The processes and threads of its workers now, as a jail's limit `pids` counts them. */
  threads(): Promise<number>;
  /** Ends the program, and every worker with it. */
  close(): Promise<void>;
}

/** Whether the environment names a remote and its engines: the browser tests skip without. */
export const hasRemote = (): boolean =>
  Boolean(process.env["PAIDIA_REMOTE"] && process.env["PAIDIA_ENGINES"]);

/** Starts the remote; `origins` are the pages that may use it (none: only a client that is no page). */
export async function startRemote(origins: readonly string[] = []): Promise<LoopbackRemote> {
  const program = process.env["PAIDIA_REMOTE"];
  const engines = process.env["PAIDIA_ENGINES"];
  if (!program || !engines)
    throw new Error("PAIDIA_REMOTE and PAIDIA_ENGINES name the remote's program and the engines");
  const child = spawn(
    program,
    [
      ...[engines, "--jail", "unsafe-process", "--listen", "127.0.0.1:0", "--stop-on-stdin-close"],
      ...origins.flatMap((origin) => ["--origin", origin]),
    ],
    { stdio: ["pipe", "pipe", "inherit"] },
  );
  const ended = new Promise<void>((resolve) => child.once("close", () => resolve()));
  // It ends with its input, so a caller that fails before it closes the remote leaves none behind.
  const close = async () => {
    child.stdin.end();
    const late = setTimeout(() => child.kill("SIGKILL"), 10_000);
    await ended;
    clearTimeout(late);
  };
  // It says where it listens, then its ticket secret, a line each.
  const said = new Map<string, string>();
  const listening = (async () => {
    for await (const line of createInterface({ input: child.stdout })) {
      const [word = "", value = ""] = line.split(" ");
      said.set(word, value);
      if (said.has("listening") && said.has("secret")) return;
    }
    throw new Error(`${program} ended before it listened`);
  })();
  try {
    await Promise.race([listening, new Promise((_, reject) => child.once("error", reject))]);
  } catch (error) {
    await close();
    throw error;
  }
  const url = said.get("listening") as string;
  const secret = new Uint8Array(Buffer.from(said.get("secret") as string, "hex"));
  return {
    remote: { url, ticket: () => signRemoteTicket(secret, { ttlSeconds: 60, audience: url }) },
    threads: () => threadsBelow(child.pid as number),
    close,
  };
}

/** The threads of all processes that `pid` started, and of those they started. */
async function threadsBelow(pid: number): Promise<number> {
  const processes = new Map<number, { parent: number; threads: number }>();
  for (const name of await readdir("/proc")) {
    if (!/^\d+$/.test(name)) continue;
    // One that has ended meanwhile counts for nothing.
    const status = await readFile(`/proc/${name}/status`, "utf8").catch(() => "");
    const field = (key: string) =>
      Number(new RegExp(`^${key}:\\s*(\\d+)`, "m").exec(status)?.[1] ?? 0);
    processes.set(Number(name), { parent: field("PPid"), threads: field("Threads") });
  }
  const below = (parent: number): number =>
    [...processes]
      .filter(([, process]) => process.parent === parent)
      .reduce((sum, [id, { threads }]) => sum + threads + below(id), 0);
  return below(pid);
}
