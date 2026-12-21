/**
 * A remote on loopback for the packages that run on one (docs/plan.md L23, L46): the framework's
 * `paidia serve --engines` over a directory of engines, with the sandbox that contains nothing
 * (`unsafe-process`). A site's operator runs the same server with the jail.
 *
 * A language's own check gives `remote` to `startPackage(dir, { remote })`, a browser test to
 * `startTestServer({ remote })`. The server is a program that is started, never a library that is
 * imported: its licence is AGPL-3.0-or-later. Two environment variables name what Nix built
 * (modules/dev/remote.nix):
 *
 *   PAIDIA_KIT       the `paidia` command with the engine server (the framework's `remote-kit`)
 *   PAIDIA_ENGINES   the engines directory (`lib.mkRemoteEngines`)
 */
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { signRemoteToken } from "@paidia/protocol";

export interface LoopbackRemote {
  /** What `startPackage` and `startTestServer` take: its URL, and a fresh ticket a connection. */
  remote: { url: string; token: () => Promise<string> };
  /** Ends the program, and every worker with it. */
  close(): Promise<void>;
}

/** Whether the environment names a remote and its engines: the browser tests skip without. */
export const hasRemote = (): boolean =>
  Boolean(process.env["PAIDIA_KIT"] && process.env["PAIDIA_ENGINES"]);

/** Starts the remote; `origins` are the pages that may use it (none: only a client that is no page). */
export async function startRemote(origins: readonly string[] = []): Promise<LoopbackRemote> {
  const program = process.env["PAIDIA_KIT"];
  const engines = process.env["PAIDIA_ENGINES"];
  if (!program || !engines)
    throw new Error("PAIDIA_KIT and PAIDIA_ENGINES name the paidia command and the engines");
  const child = spawn(
    program,
    [
      ...["serve", "--engines", engines, "--sandbox", "unsafe-process", "--listen", "127.0.0.1:0"],
      ...origins.flatMap((origin) => ["--origin", origin]),
    ],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  const ended = new Promise<void>((resolve) => child.once("close", () => resolve()));
  // A caller that fails before it closes the remote leaves none behind.
  const leave = () => child.kill("SIGTERM");
  process.once("exit", leave);
  const close = async () => {
    process.off("exit", leave);
    leave();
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
    remote: { url, token: () => signRemoteToken(secret, { ttlSeconds: 60, audience: url }) },
    close,
  };
}
