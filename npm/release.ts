/**
 * The versions of the npm packages (docs/plan.md L74, docs/npm.md): `npm/releases.json` has a row for
 * each package that was published, and a row's `release` is the tag whose workflow publishes it
 * (.github/workflows/release.yml).
 *
 *   node npm/release.ts prepare <packages> <tag> [<id>[=patch|minor|major]…]
 *       moves each package whose files are not those of its row, or that needs another major version
 *       of the framework, by the rule of `level`, and the ones named. It also takes the sentences that
 *       are true only until the first release out of the documents (`withoutUnpublished`). The dev
 *       shell's `npm-release' builds the packages and runs it.
 *   node npm/release.ts list <tag>
 *       the ids that the tag publishes, one on each line
 *   node npm/release.ts check <packages> <tag>
 *       whether each of them is what its row says, as built from the tag's commit
 *   node npm/release.ts notes <tag>
 *       what the tag publishes, in Markdown: the text of the release on GitHub, which the workflow
 *       gives its draft
 *   node npm/release.ts staged <archives> <tag>
 *       whether what a release would publish is what was built here, before a maintainer approves it:
 *       the versions that wait on npm, and the draft on GitHub. Runs as the maintainer who is logged in
 *       to npm and to GitHub (`gh`). It downloads each staged version of the tag (`npm stage list' and
 *       `download'), compares it with its archive, and holds it to the dist-tag `latest'. One that is
 *       published already, after a release that failed in part, is compared by its integrity
 *       (`npm view'). Of the draft it compares the text, and `SHA512SUMS', its one file. It exits 1 for a
 *       difference or for something that is missing, and it approves and publishes nothing. The dev
 *       shell's `npm-staged' builds the archives and runs it.
 *
 * `<packages>' is a directory with a package in `<id>/' each (`nix build .#npm-packages'), `<archives>'
 * one with their `.tgz' (`nix build .#npm-tarballs').
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type Built,
  type Manifest,
  majorOf,
  needed,
  REPOSITORY,
  type Row,
  read,
} from "./package.ts";

export type Rows = Record<string, Row>;
const LEVELS = ["patch", "minor", "major"] as const;
export type Level = (typeof LEVELS)[number];

const FILE = join(import.meta.dirname, "releases.json");
const ROOT = join(import.meta.dirname, "..");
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
  /** The dist-tag that it takes when it is approved. */
  tag?: string;
}

/** The dist-tag of every version, as the workflow gives it: none here is a prerelease. */
const DIST_TAG = "latest";

/** The version of the empty package that holds a new name until its first version is published (docs/npm.md). */
const STAND_IN = "0.0.0-name";

/** The integrity of an archive, as npm shows it for a published version (`dist.integrity`). */
export const integrity = (bytes: Uint8Array): string =>
  `sha512-${createHash("sha512").update(bytes).digest("base64")}`;

/**
 * What waits on npm against what was built here. `same` are the versions of the tag whose staged
 * archive is the one built, with the id to approve, and `done` the ones that are published with it
 * already. `standIns` hold new names, and are rejected after the first version is published: npm drops a
 * name of which nothing waits and nothing is published. `wrong` is what must not be approved: a version of
 * the tag that is neither, or whose archive or dist-tag differs, and another staged version of a language.
 * `published` gives the integrity of a version on npm, if it is there.
 */
export function staged(
  rows: readonly [id: string, row: Row][],
  items: readonly Staged[],
  archive: (id: string, version: string) => Uint8Array | undefined,
  download: (stage: string) => Uint8Array,
  published: (spec: string) => string | undefined,
): { same: string[]; done: string[]; standIns: string[]; wrong: string[] } {
  const same: string[] = [];
  const done: string[] = [];
  const standIns: string[] = [];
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
        if (item.tag !== DIST_TAG)
          wrong.push(
            `${spec} ${item.id}: its dist-tag is ${item.tag ?? "not given"}, not ${DIST_TAG}`,
          );
        else if (integrity(download(item.id)) === integrity(built)) same.push(`${spec} ${item.id}`);
        else wrong.push(`${spec} ${item.id}: its archive is not the one built here`);
  }
  for (const item of items)
    if (item.packageName.startsWith("@paidia/lang-") && !expected.has(item.id)) {
      const line = `${item.packageName}@${item.version} ${item.id}`;
      if (item.version === STAND_IN) standIns.push(line);
      else wrong.push(`${line}: staged, and the tag publishes no such version`);
    }
  return { same, done, standIns, wrong };
}

/** A release on GitHub: its text, the names of its files, and its `SHA512SUMS` if it has one. */
export interface Release {
  body: string;
  assets: readonly string[];
  sums: string | undefined;
}

/**
 * `SHA512SUMS` of these archives, as the workflow's `sha512sum -- *.tgz` writes it. They are read one
 * after another: those of all languages have hundreds of megabytes.
 */
export const sumsOf = (files: readonly string[], read: (file: string) => Uint8Array): string =>
  files
    .toSorted((a, b) => (a < b ? -1 : 1))
    .map((file) => `${createHash("sha512").update(read(file)).digest("hex")}  ${file}\n`)
    .join("");

/** What of the release on GitHub is not what is made here: its text, its sums, a file more or less. */
export function releaseProblems(
  release: Release | undefined,
  made: { text: string; sums: string },
): string[] {
  if (release === undefined)
    return ["GitHub has no draft of the release: the workflow makes it last"];
  // GitHub's editor ends lines with CR LF.
  const plain = (text: string) => text.replaceAll("\r\n", "\n").trimEnd();
  const problems: string[] = [];
  if (release.assets.join() !== "SHA512SUMS")
    problems.push(
      `the release on GitHub holds ${release.assets.join(", ") || "no file"}, not SHA512SUMS alone`,
    );
  if (release.sums !== undefined && release.sums !== made.sums)
    problems.push("SHA512SUMS of the release on GitHub is not that of the archives built here");
  const expected = plain(made.text).split("\n");
  const lines = plain(release.body).split("\n");
  const at = Array.from({ length: Math.max(expected.length, lines.length) }).findIndex(
    (_, i) => expected[i] !== lines[i],
  );
  if (at >= 0)
    problems.push(
      `the text of the release on GitHub is not the one made here, from its line ${at + 1}: ${lines[at] ?? "(it ends)"}`,
    );
  return problems;
}

/**
 * The text of a release on GitHub, a row for each package: about 7,000 characters with all 65, of the
 * 125,000 that GitHub takes.
 */
export const notes = (rows: readonly [id: string, row: Row][]) => `| Package | Version | Holds |
|---|---|---|
${rows.map(([id, row]) => `| [\`@paidia/lang-${id}\`](https://www.npmjs.com/package/@paidia/lang-${id}/v/${row.version}) | ${row.version} | ${row.toolchain} |`).join("\n")}
`;

/**
 * Whether a text has a marker of a sentence that is true only until the first release (that npm has no such
 * package yet): it stands between `<!-- unpublished -->` and `<!-- /unpublished -->`, as in the framework.
 */
export const hasUnpublished = (text: string): boolean => /<!--\s*\/?unpublished\b/.test(text);

/** A document without those sentences: a paragraph goes with its empty line, a sentence with its space. */
export const withoutUnpublished = (text: string): string =>
  text
    .replace(/^<!-- unpublished -->\n[\s\S]*?^<!-- \/unpublished -->\n\n?/gm, "")
    .replace(/ *<!-- unpublished -->[\s\S]*?<!-- \/unpublished -->/g, "");

/** The documents that may have one: README, AGENTS.md and those of `docs/`, but for the decisions. */
export const documents = (): string[] => [
  join(ROOT, "README.md"),
  join(ROOT, "AGENTS.md"),
  ...readdirSync(join(ROOT, "docs"))
    .filter((file) => file.endsWith(".md") && file !== "plan.md")
    .map((file) => join(ROOT, "docs", file)),
];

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
    for (const path of documents()) {
      const text = readFileSync(path, "utf8");
      if (hasUnpublished(text)) writeFileSync(path, withoutUnpublished(text));
    }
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
    const going = released(rows, tag);
    const fileOf = (id: string, version: string) => `paidia-lang-${id}-${version}.tgz`;
    const archive = (file: string) => readFileSync(join(archives, file));
    const built = going
      .map(([id, { version }]) => fileOf(id, version))
      .filter((file) => existsSync(join(archives, file)));
    const scratch = mkdtempSync(join(tmpdir(), "staged-"));
    const run = (command: string, cwd: string, ...args: string[]) =>
      execFileSync(command, args, {
        cwd,
        encoding: "utf8",
        maxBuffer: 1 << 26,
        // npm lists each archive's files on its second stream; an error still carries them.
        stdio: ["ignore", "pipe", "pipe"],
      });
    const npm = (cwd: string, ...args: string[]) => run("npm", cwd, ...args);
    const gh = (...args: string[]) => run("gh", scratch, "release", ...args, "--repo", REPOSITORY);
    /** What `read` gives, or `undefined` where the command says that there is no such thing. */
    const unless = <T>(missing: string, read: () => T): T | undefined => {
      try {
        return read();
      } catch (error) {
        if (String((error as { stderr?: unknown }).stderr).includes(missing)) return undefined;
        throw error;
      }
    };
    try {
      const found = unless(
        "release not found",
        () =>
          JSON.parse(gh("view", tag, "--json", "body,assets,isDraft")) as {
            body: string;
            assets: { name: string }[];
            isDraft: boolean;
          },
      );
      const assets = found?.assets.map(({ name }) => name) ?? [];
      const problems = releaseProblems(
        found && {
          body: found.body,
          assets,
          sums: assets.includes("SHA512SUMS")
            ? gh("download", tag, "--pattern", "SHA512SUMS", "--output", "-")
            : undefined,
        },
        { text: notes(going), sums: sumsOf(built, archive) },
      );
      const { same, done, standIns, wrong } = staged(
        going,
        JSON.parse(npm(scratch, "stage", "list", "--json")) as Staged[],
        (id, version) => {
          const file = fileOf(id, version);
          return built.includes(file) ? archive(file) : undefined;
        },
        // npm writes the archive into the directory it runs in, under a name of its own.
        (stage) => {
          const into = mkdtempSync(join(scratch, "one-"));
          npm(into, "stage", "download", stage);
          const [file, ...others] = readdirSync(into);
          if (file === undefined || others.length > 0)
            throw new Error(`npm stage download ${stage} did not write one file`);
          return readFileSync(join(into, file));
        },
        // npm says nothing of a version that is not there, and fails for a name that is not (E404).
        (spec) =>
          unless("E404", () => npm(scratch, "view", spec, "dist.integrity").trim() || undefined),
      );
      for (const spec of done) console.log(`${spec}: published already`);
      for (const line of same) console.log(line);
      for (const line of standIns)
        console.log(
          `${line}: holds the name; reject it once a version of the package is published`,
        );
      wrong.push(...problems);
      for (const problem of wrong) console.error(problem);
      if (wrong.length > 0) process.exitCode = 1;
      else
        console.log(
          `What is built here: ${same.length} staged versions, ${done.length} published ones, and the ${found?.isDraft ? "draft" : "published release"} on GitHub`,
        );
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  } else throw new Error("usage: release.ts prepare|list|check|notes|staged …");
}
