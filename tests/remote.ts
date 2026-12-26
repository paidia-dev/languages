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
import { setTimeout as sleep } from "node:timers/promises";
import { signRemoteTicket } from "@paidia/protocol";

export interface LoopbackRemote {
  /** What `startPackage` and `startTestServer` take: its URL, and a fresh ticket a connection. */
  remote: { url: string; ticket: () => Promise<string> };
  /** The processes and threads of its workers now, as a jail's limit `pids` counts them. */
  threads(): Promise<number>;
  /**
   * Waits until its workers compute, or no more: ten looks in a row, 0.1 s apart, find the same. They compute if
   * one of their threads has the processor or waits for it. Says how many seconds of processor time they used from
   * the call to the first of the ten, as the clock tells how busy the machine is. `Infinity` if they used a minute
   * of it, or if five minutes went by.
   */
  comesTo(state: "compute" | "rest"): Promise<number>;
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
  const pid = child.pid as number;
  const secret = new Uint8Array(Buffer.from(said.get("secret") as string, "hex"));
  return {
    remote: { url, ticket: () => signRemoteTicket(secret, { ttlSeconds: 60, audience: url }) },
    threads: async () =>
      [...(await processesBelow(pid)).values()].reduce((sum, { threads }) => sum + threads, 0),
    comesTo: async (state) => {
      const end = performance.now() + 300_000;
      const before = await processesBelow(pid);
      // By process, as one that has ended is in no later look.
      const used = new Map<number, number>();
      let first = 0;
      for (let looks = 0; performance.now() < end; await sleep(100)) {
        const now = await processesBelow(pid);
        for (const [id, { seconds }] of now) used.set(id, seconds - (before.get(id)?.seconds ?? 0));
        const sum = [...used.values()].reduce((a, b) => a + b, 0);
        if (sum > 60) break;
        if (looks === 0) first = sum;
        const computes = (await Promise.all([...now.keys()].map(threadStates)))
          .flat()
          .includes("R");
        looks = computes === (state === "compute") ? looks + 1 : 0;
        if (looks === 10) return Math.round(first * 100) / 100;
      }
      return Number.POSITIVE_INFINITY;
    },
    close,
  };
}

interface Process {
  threads: number;
  /** The processor time that it has used. */
  seconds: number;
}

/** What follows the program's name in a `stat` of `/proc`: the name may hold spaces and brackets. */
const afterName = (stat: string) => stat.slice(stat.lastIndexOf(")") + 2).split(" ");

/** The state of each thread of a process, in the letters of `/proc`. One that has ended has none. */
async function threadStates(pid: number): Promise<string[]> {
  const tasks = await readdir(`/proc/${pid}/task`).catch(() => []);
  const stats = tasks.map((id) => readFile(`/proc/${pid}/task/${id}/stat`, "utf8").catch(() => ""));
  return (await Promise.all(stats)).map((stat) => afterName(stat)[0] ?? "");
}

/** All processes that `pid` started, and those they started. */
async function processesBelow(pid: number): Promise<Map<number, Process>> {
  const processes = new Map<number, Process & { parent: number }>();
  for (const name of await readdir("/proc")) {
    if (!/^\d+$/.test(name)) continue;
    // One that has ended meanwhile counts for nothing.
    const stat = await readFile(`/proc/${name}/stat`, "utf8").catch(() => "");
    const fields = afterName(stat).map(Number);
    const field = (number: number) => fields[number - 3] ?? 0;
    // The kernel tells the time in hundredths, spent in the program and in the kernel for it.
    const seconds = (field(14) + field(15)) / 100;
    processes.set(Number(name), { parent: field(4), threads: field(20), seconds });
  }
  const below = (parent: number): [number, Process][] =>
    [...processes]
      .filter(([, process]) => process.parent === parent)
      .flatMap(([id, process]): [number, Process][] => [[id, process], ...below(id)]);
  return new Map(below(pid));
}
