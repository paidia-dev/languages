/**
 * The dev shell's `outdated`: for each toolchain of `toolchains` (modules/dev/outdated.nix) the version
 * here, the newest one at its source, and the source. It changes nothing.
 *
 *   node languages/outdated.ts <toolchains.json> [<language or toolchain>…]
 *
 * It exits with 1 if a source did not answer, or has no version of the form that the toolchain names,
 * and with 2 for a name that is neither.
 */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export interface Toolchain {
  /** The version here, or the commit where `branch` names one. */
  version: string;
  /** The languages it is for. */
  languages: string[];
  /**
   * The address of a Git repository; with a slash at its end, of a page that links to the releases;
   * `npm:<package>` or `crate:<name>`; or null, with a reason.
   */
  source: string | null;
  /** A release's tag or link, with `*` for its version: `6.*` takes only the releases of 6, `refs/heads/…` a branch's name. */
  tag: string;
  /** The branch whose newest commit counts, for a toolchain that takes no release. */
  branch: string | null;
  /** Why it has no source that can be asked. */
  reason: string | null;
}

function compare(a: string, b: string): number {
  const [x, y] = [a.split(".").map(Number), b.split(".").map(Number)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const difference = (x[i] ?? 0) - (y[i] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/**
 * The newest version among names of the form `tag`. Only numbers with points between them are one:
 * a candidate, a date and a build's number are no release. `whole` is for a project that numbers its
 * releases 34, 35, …: there only a number without a point is one.
 */
export function newest(names: string[], tag: string, whole = false): string | undefined {
  const [before = "", after = ""] = tag.split("*");
  const line = /[\d.]*$/.exec(before)?.[0] ?? "";
  return names
    .filter((n) => n.startsWith(before) && n.endsWith(after))
    .map((n) => line + n.slice(before.length, n.length - after.length))
    .filter((version) => (whole ? /^\d+$/ : /^\d+(\.\d+)+$/).test(version))
    .toSorted(compare)
    .at(-1);
}

/**
 * Whether `here` is behind. A commit may be cut short; words around a version do not count. A candidate
 * is behind the release of its number. A newer candidate is never told of (`newest`): which one to take
 * is the choice of whoever took this one.
 */
export function behind(here: string, there: string, branch: boolean): boolean {
  if (branch) return !there.startsWith(here);
  const [, own, candidate] = /(?:^|\s)v?(\d+(?:\.\d+)*)(-[a-z])?/i.exec(here) ?? [];
  if (own === undefined) return true;
  const difference = compare(own, there);
  return difference < 0 || (difference === 0 && candidate !== undefined);
}

/** A connection that is lost is tried once more: some sixty are open at a time. */
async function ask(url: string, init: RequestInit = {}): Promise<Response> {
  const once = () => fetch(url, { ...init, signal: AbortSignal.timeout(60_000) });
  const response = await once().catch(once);
  if (!response.ok) throw new Error(`${response.status} from ${new URL(url).host}`);
  return response;
}

/** A line of Git's protocol: its length in four hexadecimal digits, and the text. */
const packet = (text: string) => (text.length + 4).toString(16).padStart(4, "0") + text;

/**
 * The names under `prefix` of a Git repository with their commits, by the second version of Git's
 * protocol over HTTP: every host has it, and it has no limit of requests as the hosts' own interfaces do.
 */
async function refs(repository: string, prefix: string): Promise<[name: string, commit: string][]> {
  const response = await ask(`${repository}.git/git-upload-pack`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-git-upload-pack-request",
      "Git-Protocol": "version=2",
    },
    body: `${packet("command=ls-refs\n")}0001${packet(`ref-prefix ${prefix}\n`)}0000`,
  });
  return [...(await response.text()).matchAll(/([0-9a-f]{40}) (\S+)\n/g)].map(
    ([, commit, name]) => [(name as string).slice(prefix.length), commit as string],
  );
}

/** The names of the releases at `source`: the versions, the tags or the links. */
async function releases(source: string, tag: string): Promise<string[]> {
  const [, kind, name = ""] = /^(npm|crate):(.*)/.exec(source) ?? [];
  if (kind === "npm") {
    // The short form of the answer, without each version's texts.
    const headers = { Accept: "application/vnd.npm.install-v1+json" };
    const response = await ask(`https://registry.npmjs.org/${name}`, { headers });
    return Object.keys(((await response.json()) as { versions: object }).versions);
  }
  if (kind === "crate") {
    const folder = name.length > 3 ? `${name.slice(0, 2)}/${name.slice(2, 4)}` : `${name.length}`;
    const lines = await (await ask(`https://index.crates.io/${folder}/${name}`)).text();
    return lines
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as { vers: string; yanked: boolean })
      .filter((release) => !release.yanked)
      .map((release) => release.vers);
  }
  if (source.endsWith("/")) {
    const page = await (await ask(source)).text();
    return [...page.matchAll(/href="([^"]+)"/g)].map(([, link]) => link as string);
  }
  const before = tag.split("*")[0] as string;
  const kindOf = before.startsWith("refs/") ? "" : "refs/tags/";
  return (await refs(source, kindOf + before)).map(([rest]) => before + rest);
}

/** The newest version at the toolchain's source. */
async function latest(source: string, { version, tag, branch }: Toolchain): Promise<string> {
  const found =
    branch === null
      ? newest(await releases(source, tag), tag, /^\d+$/.test(version))
      : (await refs(source, `refs/heads/${branch}`)).find(([rest]) => rest === "")?.[1];
  if (found === undefined) throw new Error(`nothing of the form ${branch ?? tag}`);
  return found;
}

async function main([list, ...asked]: string[]): Promise<void> {
  const all = JSON.parse(readFileSync(list as string, "utf8")) as Record<string, Toolchain>;
  const unknown = asked.filter(
    (a) => !Object.entries(all).some(([name, t]) => name === a || t.languages.includes(a)),
  );
  if (unknown.length > 0) {
    console.error(`outdated: no toolchain or language ${unknown.join(", ")}`);
    process.exitCode = 2;
    return;
  }
  const chosen = Object.entries(all).filter(
    ([name, t]) =>
      asked.length === 0 || asked.includes(name) || t.languages.some((l) => asked.includes(l)),
  );
  const rows = await Promise.all(
    chosen.map(async ([name, toolchain]) => {
      const { source, branch, reason } = toolchain;
      const short = (version: string) => (branch === null ? version : version.slice(0, 10));
      const here = short(toolchain.version);
      if (source === null) return { mark: " ", name, here, there: "-", from: reason ?? "" };
      const from = branch === null ? source : `${source} (${branch})`;
      try {
        const there = await latest(source, toolchain);
        const mark = behind(here, there, branch !== null) ? "*" : " ";
        return { mark, name, here, there: short(there), from };
      } catch (error) {
        return { mark: "?", name, here, there: (error as Error).message, from };
      }
    }),
  );
  const width = (of: "name" | "here" | "there") => Math.max(...rows.map((r) => r[of].length));
  const [name, here, there] = [width("name"), width("here"), width("there")];
  for (const r of rows)
    console.log(
      `${r.mark} ${r.name.padEnd(name)}  ${r.here.padEnd(here)}  ${r.there.padEnd(there)}  ${r.from}`,
    );
  const count = (mark: string) => rows.filter((r) => r.mark === mark).length;
  console.log(`\n${count("*")} of ${rows.length} are behind (*)`);
  if (count("?") > 0) {
    console.log(`${count("?")} without an answer (?)`);
    process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
  await main(process.argv.slice(2));
