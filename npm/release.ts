/**
 * The versions of the npm packages (docs/plan.md L74, docs/npm.md): `npm/releases.json` has a row for
 * each package that was published, and a row's `release` is the tag whose workflow publishes it
 * (.github/workflows/release.yml).
 *
 *   node npm/release.ts prepare <packages> <tag> [<id>[=patch|minor|major]…]
 *       moves each package whose files are not those of its row, or that needs another major version
 *       of the framework, by the rule of `level`, and the ones named. The dev shell's `npm-release'
 *       builds the packages and runs it.
 *   node npm/release.ts list <tag>
 *       the ids that the tag publishes, one on each line
 *   node npm/release.ts check <packages> <tag>
 *       whether each of them is what its row says, as built from the tag's commit
 *   node npm/release.ts notes <tag>
 *       what the tag publishes, in Markdown, for the release on GitHub
 *   node npm/release.ts staged <archives> <tag>
 *       whether what waits on npm for approval is what was built here: downloads each staged version of
 *       the tag (`npm stage list' and `download', as the maintainer who is logged in) and compares it
 *       with its archive. One that is published already, after a release that failed in part, is compared
 *       by its integrity (`npm view'). The dev shell's `npm-staged' builds the archives and runs it.
 *
 * `<packages>' is a directory with a package in `<id>/' each (`nix build .#npm-packages'), `<archives>'
 * one with their `.tgz' (`nix build .#npm-tarballs').
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Built, type Manifest, majorOf, needed, type Row, read } from "./package.ts";

export type Rows = Record<string, Row>;
const LEVELS = ["patch", "minor", "major"] as const;
export type Level = (typeof LEVELS)[number];

const FILE = join(import.meta.dirname, "releases.json");
const TAG = /^npm-\d{4}-\d\d-\d\d(?:\.\d+)?$/;

/**
 * What a page can name of a language: the language itself, and each output, option and value. One that
 * goes breaks the pages that say it.
 */
export const names = ({ id, aliases = [], outputs }: Manifest): string[] => [
  ...[id, ...aliases].map((name) => `language ${name}`),
  ...outputs.flatMap((output) => [
    `output ${output.id}`,
    ...(output.options ?? []).flatMap((option) => [
      `option ${output.id}.${option.id}`,
      ...option.values.map((value) => `option ${output.id}.${option.id}=${value.id}`),
    ]),
  ]),
];

/**
 * How far a version moves from the package that a row names to the one that is built. A patch installs
 * wherever the version before it did, so one that needs a newer framework is a minor step at least.
 */
export function level(row: Row, manifest: Manifest, needs: string): Level {
  const now = names(manifest);
  if (row.names.some((name) => !now.includes(name)) || majorOf(row.needs) !== majorOf(needs))
    return "major";
  const more = now.some((name) => !row.names.includes(name));
  return more || row.toolchain !== manifest.version || row.needs !== needs ? "minor" : "patch";
}

export function moved(version: string, by: Level): string {
  const [major = 0, minor = 0, patch = 0] = version.split(".").map(Number);
  if (by === "major") return `${major + 1}.0.0`;
  return by === "minor" ? `${major}.${minor + 1}.0` : `${major}.${minor}.${patch + 1}`;
}

/** The rows after a release: those of the packages that go with it are new, the others as they were. */
export function prepare(
  rows: Rows,
  built: ReadonlyMap<string, Built>,
  tag: string,
  framework: string,
  asked: ReadonlyMap<string, Level | undefined>,
): Rows {
  if (!TAG.test(tag)) throw new Error(`${tag} is no release's tag, such as npm-2027-01-31`);
  if (Object.values(rows).some((row) => row.release === tag))
    throw new Error(`${tag} has published already: a second release of a day is ${tag}.2`);
  for (const id of asked.keys()) if (!built.has(id)) throw new Error(`no package ${id}`);
  const next = { ...rows };
  for (const [id, { path, manifest }] of built) {
    const row = rows[id];
    const needs = needed(framework, path, row);
    if (row?.package === path && row.needs === needs && !asked.has(id)) continue;
    const rule = row && level(row, manifest, needs);
    const by = asked.get(id) ?? rule;
    if (rule && by && LEVELS.indexOf(by) < LEVELS.indexOf(rule))
      throw new Error(`${id}=${by}: what changed takes a ${rule} step at least`);
    next[id] = {
      version: row && by ? moved(row.version, by) : "1.0.0",
      release: tag,
      needs,
      toolchain: manifest.version,
      package: path,
      names: names(manifest),
    };
  }
  return Object.fromEntries(Object.entries(next).sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** The rows that a tag publishes. */
export function released(rows: Rows, tag: string): [id: string, row: Row][] {
  const found = Object.entries(rows).filter(([, row]) => row.release === tag);
  if (found.length === 0) throw new Error(`no row of npm/releases.json is released by ${tag}`);
  return found;
}

/** What is not as a row says, of the package built for it. */
export function differences(id: string, row: Row, built: Built, contents: unknown): string[] {
  const { name, version, peerDependencies } = contents as Record<string, unknown>;
  const says: [what: string, is: unknown, row: unknown][] = [
    ["name", name, `@paidia/lang-${id}`],
    ["version", version, row.version],
    ["framework", (peerDependencies as Record<string, string>)["@paidia/core"], row.needs],
    ["toolchain", built.manifest.version, row.toolchain],
    ["files", built.path, row.package],
  ];
  return says
    .filter(([, is, said]) => is !== said)
    .map(([what, is, said]) => `${id}: its ${what}: ${is}, and its row says ${said}`);
}

/** A version that waits on npm for approval, as `npm stage list --json' gives it. */
export interface Staged {
  id: string;
  packageName: string;
  version: string;
}

/** The integrity of an archive, as npm shows it for a published version (`dist.integrity`). */
export const integrity = (bytes: Uint8Array): string =>
  `sha512-${createHash("sha512").update(bytes).digest("base64")}`;

/**
 * What waits on npm against what was built here. `same` are the versions of the tag whose staged
 * archive is the one built, with the id to approve, and `done` the ones that are published with it
 * already. `wrong` is what must not be approved: a version of the tag that is neither, or whose archive
 * differs, and a staged version of a language that the tag does not publish. `published` gives the
 * integrity of a version on npm, if it is there.
 */
export function staged(
  rows: readonly [id: string, row: Row][],
  items: readonly Staged[],
  archive: (id: string, version: string) => Uint8Array | undefined,
  download: (stage: string) => Uint8Array,
  published: (spec: string) => string | undefined,
): { same: string[]; done: string[]; wrong: string[] } {
  const same: string[] = [];
  const done: string[] = [];
  const wrong: string[] = [];
  const expected = new Set<string>();
  for (const [id, row] of rows) {
    const spec = `@paidia/lang-${id}@${row.version}`;
    const built = archive(id, row.version);
    const found = items.filter((item) => `${item.packageName}@${item.version}` === spec);
    for (const item of found) expected.add(item.id);
    if (built === undefined) wrong.push(`${spec}: no archive of it is built here`);
    else if (found.length === 0) {
      const there = published(spec);
      if (there === undefined) wrong.push(`${spec}: not staged`);
      else if (there === integrity(built)) done.push(spec);
      else wrong.push(`${spec}: published, and its archive is not the one built here`);
    } else
      for (const item of found)
        if (integrity(download(item.id)) === integrity(built)) same.push(`${spec} ${item.id}`);
        else wrong.push(`${spec} ${item.id}: its archive is not the one built here`);
  }
  for (const item of items)
    if (item.packageName.startsWith("@paidia/lang-") && !expected.has(item.id))
      wrong.push(
        `${item.packageName}@${item.version} ${item.id}: staged, and the tag publishes no such version`,
      );
  return { same, done, wrong };
}

export const notes = (rows: readonly [id: string, row: Row][]) => `| Package | Version | Holds |
|---|---|---|
${rows.map(([id, row]) => `| [\`@paidia/lang-${id}\`](https://www.npmjs.com/package/@paidia/lang-${id}/v/${row.version}) | ${row.version} | ${row.toolchain} |`).join("\n")}
`;

if (import.meta.main) {
  const rows = JSON.parse(readFileSync(FILE, "utf8")) as Rows;
  const [command, ...given] = process.argv.slice(2);
  if (command === "prepare") {
    const [packages = "", tag = "", ...asked] = given;
    const built = new Map(readdirSync(packages).map((id) => [id, read(join(packages, id))]));
    const levels = asked.map((one): [string, Level | undefined] => {
      const [id = "", by] = one.split("=");
      const found = LEVELS.find((l) => l === by);
      if (by !== undefined && found === undefined) throw new Error(`${by}: ${LEVELS.join(", ")}`);
      return [id, found];
    });
    const lock = process.env["PAIDIA_VERSION"];
    if (!lock) throw new Error("PAIDIA_VERSION: the framework's version in flake.lock");
    const next = prepare(rows, built, tag, lock, new Map(levels));
    writeFileSync(FILE, `${JSON.stringify(next, null, 2)}\n`);
    for (const [id, row] of Object.entries(next))
      if (row.release === tag) console.log(`${id} ${rows[id]?.version ?? "new"} -> ${row.version}`);
    for (const id of Object.keys(next))
      if (!built.has(id)) console.log(`${id} is built no more: say so on npm (npm deprecate)`);
  } else if (command === "list") {
    for (const [id] of released(rows, given[0] ?? "")) console.log(id);
  } else if (command === "check") {
    const [packages = "", tag = ""] = given;
    const wrong = released(rows, tag).flatMap(([id, row]) => {
      const at = join(packages, id);
      if (!existsSync(at)) return [`${id}: not built`];
      return differences(
        id,
        row,
        read(at),
        JSON.parse(readFileSync(join(at, "package.json"), "utf8")),
      );
    });
    for (const problem of wrong) console.error(problem);
    if (wrong.length > 0) process.exitCode = 1;
  } else if (command === "notes") {
    process.stdout.write(notes(released(rows, given[0] ?? "")));
  } else if (command === "staged") {
    const [archives = "", tag = ""] = given;
    const scratch = mkdtempSync(join(tmpdir(), "staged-"));
    const npm = (cwd: string, ...args: string[]) =>
      execFileSync("npm", args, {
        cwd,
        encoding: "utf8",
        maxBuffer: 1 << 26,
        // npm lists each archive's files on its second stream; an error still carries them.
        stdio: ["ignore", "pipe", "pipe"],
      });
    try {
      const { same, done, wrong } = staged(
        released(rows, tag),
        JSON.parse(npm(scratch, "stage", "list", "--json")) as Staged[],
        (id, version) => {
          const file = join(archives, `paidia-lang-${id}-${version}.tgz`);
          return existsSync(file) ? readFileSync(file) : undefined;
        },
        // npm writes the archive into the directory it runs in, under a name of its own.
        (stage) => {
          const into = mkdtempSync(join(scratch, "one-"));
          npm(into, "stage", "download", stage);
          const [file, ...others] = readdirSync(into);
          if (file === undefined || others.length > 0)
            throw new Error(
              `npm stage download ${stage} wrote ${others.length + (file ? 1 : 0)} files`,
            );
          return readFileSync(join(into, file));
        },
        // npm says nothing of a version that is not there, and fails for a name that is not (E404).
        (spec) => {
          try {
            return npm(scratch, "view", spec, "dist.integrity").trim() || undefined;
          } catch (error) {
            if (String((error as { stderr?: unknown }).stderr).includes("E404")) return undefined;
            throw error;
          }
        },
      );
      for (const spec of done) console.log(`${spec}: published already`);
      for (const line of same) console.log(line);
      for (const problem of wrong) console.error(problem);
      if (wrong.length > 0) process.exitCode = 1;
      else
        console.log(
          `The archives built here: ${same.length} staged versions, ${done.length} published ones`,
        );
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  } else throw new Error("usage: release.ts prepare|list|check|notes|staged …");
}
