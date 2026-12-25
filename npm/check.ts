/**
 * The npm packages as a site without Nix gets them (`checks.npm`, modules/dev/npm.nix):
 *
 *   node npm/check.ts <packages> <archives> [--write]
 *
 * 1. Each holds what an npm package of a language has to: licences, where the source is that they ask
 *    for, at an address that a browser opens; no script and no dependency, and the framework as its one
 *    peer, optional; and it is no larger than npm/sizes.json says, with a tenth to spare. `--write`
 *    writes that file and ends.
 * 2. npm installs all archives into an empty project, without the network, and what it unpacks is what
 *    was packed (npm leaves some names out of an archive).
 * 3. The commands and the page of one package's README, as they stand there, give a playground that
 *    runs in Chromium. The command is given every language, as the README asks of a site with more.
 *
 * What npm does with the peer is not checked here, as it takes a registry (seen on 2026-12-25 with npm
 * 11.19 and a registry on loopback): it refuses to install a language beside a `@paidia/core` outside
 * the range, and when a site that has both moves `@paidia/core` alone, it warns and keeps the language.
 *
 * `<packages>` is a directory with a package in `<id>/` each, `<archives>` one with their `.tgz`.
 */
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { openPage, playground, startTestServer } from "@paidia/core/testing";
import { chromium } from "@playwright/test";
import { asksForSource, type Built, CDN_LIMIT, isNotice, isSource, read } from "./package.ts";

/** The package whose README is followed to a running playground. */
const OPENED = "lua";
const SPARE = 1.1;
const SIZES = join(import.meta.dirname, "sizes.json");
const MODULES = join(import.meta.dirname, "..", "node_modules");

/** Those without the file: Python, whose Pyodide (MPL-2.0) is https://github.com/pyodide/pyodide. */
const WITHOUT_SOURCE = new Set(["python"]);

const problems: string[] = [];
const [packages = "", archives = "", write] = process.argv.slice(2);
const ids = readdirSync(packages).sort();
const contentsOf = (directory: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(directory, "package.json"), "utf8"));

/** `^1.2.0`, also of a release candidate: from one version to the next major one. */
const RANGE = /^\^\d+\.\d+\.\d+(?:-[\w.]+)?$/;

function contents(id: string, built: Built): string[] {
  const directory = join(packages, id);
  const given = contentsOf(directory);
  const { license } = built.manifest;
  const readme = readFileSync(join(directory, "README.md"), "utf8");
  const peers = Object.entries((given["peerDependencies"] ?? {}) as Record<string, string>);
  const addresses = built.files
    .filter((file) => isSource(file) && file.endsWith(".txt"))
    .flatMap((file) => readFileSync(join(directory, "cdn", built.path, file), "utf8").split(/\s+/))
    .filter((word) => /^\w+:\/\//.test(word));
  const found: [wrong: boolean, what: string][] = [
    [given["name"] !== `@paidia/lang-${id}`, `it is named ${given["name"]}`],
    [given["license"] !== license, `its licence is not the manifest's, ${license}`],
    [given["scripts"] !== undefined, "it has scripts"],
    [given["dependencies"] !== undefined, "it has dependencies"],
    [
      peers.length !== 1 ||
        !peers.every(([name, range]) => name === "@paidia/core" && RANGE.test(range)) ||
        JSON.stringify(given["peerDependenciesMeta"]) !== '{"@paidia/core":{"optional":true}}',
      "its one peer is not @paidia/core, optional, up to the next major version",
    ],
    ...addresses.map((address): [boolean, string] => [
      !/^https?:\/\//.test(address),
      `no browser opens ${address}, where it says a source is`,
    ]),
    [
      / AND /.test(license) && !built.files.some((file) => isNotice(file) && !isSource(file)),
      "it bundles a toolchain and holds no licence text",
    ],
    [
      asksForSource(license) && !built.files.some(isSource) && !WITHOUT_SOURCE.has(id),
      `it is under ${license} and has no <name>.SOURCE.txt (modules/languages/_source.nix)`,
    ],
    [
      readme.includes("cdn.jsdelivr.net") === built.bytes > CDN_LIMIT,
      "its README is wrong about jsDelivr",
    ],
  ];
  return found.filter(([wrong]) => wrong).map(([, what]) => `${id}: ${what}`);
}

const megabytes = (built: Built) => Math.ceil(built.bytes / 1e5) / 10;
const built = new Map(ids.map((id) => [id, read(join(packages, id))]));
if (write === "--write") {
  const sizes = Object.fromEntries([...built].map(([id, one]) => [id, megabytes(one)]));
  writeFileSync(SIZES, `${JSON.stringify(sizes, null, 2)}\n`);
  process.exit();
}

const sizes = JSON.parse(readFileSync(SIZES, "utf8")) as Record<string, number>;
for (const id of Object.keys(sizes)) if (!built.has(id)) problems.push(`npm/sizes.json: no ${id}`);
for (const [id, one] of built) {
  problems.push(...contents(id, one));
  const size = sizes[id];
  if (size === undefined) problems.push(`npm/sizes.json lacks ${id}: ${megabytes(one)}`);
  else if (megabytes(one) > size * SPARE)
    problems.push(`${id}: ${megabytes(one)} MB unpacked, and npm/sizes.json says ${size}`);
}

// An empty project, and beside it a package with the framework's name and version: its own archive
// would have npm ask the network for what it depends on.
const root = mkdtempSync(join(tmpdir(), "npm-"));
const site = join(root, "site");
const core = join(root, "core");
for (const made of [site, core]) mkdirSync(made);
writeFileSync(
  join(site, "package.json"),
  JSON.stringify({ name: "site", private: true, dependencies: { "@paidia/core": `file:${core}` } }),
);
writeFileSync(
  join(core, "package.json"),
  JSON.stringify({
    name: "@paidia/core",
    version: contentsOf(join(MODULES, "@paidia/core"))["version"],
  }),
);

const tarballs = readdirSync(archives)
  .filter((file) => file.endsWith(".tgz"))
  .map((file) => join(archives, file));
if (tarballs.length !== ids.length)
  problems.push(`${tarballs.length} archives of ${ids.length} packages`);
const installed = spawnSync(
  "npm",
  ["install", "--offline", "--no-audit", "--no-fund", ...tarballs],
  {
    cwd: site,
    encoding: "utf8",
    env: { ...process.env, HOME: root, npm_config_cache: join(root, "cache") },
  },
);
if (installed.status !== 0) throw new Error(`npm install: ${installed.stderr}`);

const filesOf = (directory: string) =>
  readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((file) => file.isFile())
    .map((file) => {
      const path = join(file.parentPath, file.name);
      return `${relative(directory, path)} ${statSync(path).size}`;
    });
for (const id of ids) {
  const unpacked = new Set(filesOf(join(site, "node_modules/@paidia", `lang-${id}`)));
  const packed = filesOf(join(packages, id));
  for (const file of packed)
    if (!unpacked.delete(file)) problems.push(`${id}: npm left out ${file}`);
  for (const file of unpacked) problems.push(`${id}: npm added ${file}`);
}

// The road of the README, but for `npm install` from the registry, done above.
const readme = readFileSync(join(packages, OPENED, "README.md"), "utf8");
const fenced = (language: string) => {
  const block = new RegExp(`^\`\`\`${language}\\n([\\s\\S]*?)^\`\`\`$`, "m").exec(readme)?.[1];
  if (block === undefined) throw new Error(`${OPENED}'s README has no ${language}`);
  return block;
};
const [command] = fenced("sh")
  .split("\n")
  .filter((line) => line.startsWith("npx paidia "));
if (command === undefined) throw new Error(`${OPENED}'s README has no \`npx paidia'`);
const [program = "", ...options] = command.split(" ").slice(1);
const others = ids.filter((id) => id !== OPENED).map((id) => `node_modules/@paidia/lang-${id}`);
const made = spawnSync(join(MODULES, ".bin", program), [...options, ...others], {
  cwd: site,
  encoding: "utf8",
});
if (made.status !== 0) throw new Error(`${command}: ${made.stderr}`);
writeFileSync(
  join(site, "public/index.html"),
  `<!doctype html><html lang="en"><meta charset="utf-8"><title>Site</title>\n${fenced("html").replace("…", 'print("from npm")')}`,
);

const server = await startTestServer({ dir: join(site, "public"), mode: "site" });
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  page.on("pageerror", (error) => problems.push(`the page: ${error}`));
  await openPage(page, server.url);
  const element = playground(page);
  await element.ready();
  const { status, items } = await element.run();
  const printed = JSON.stringify(items);
  if (status !== "ok" || !printed.includes("from npm"))
    problems.push(`${OPENED} from npm: ${status}, ${printed}`);
} finally {
  await browser.close();
  await server.close();
}

for (const problem of problems) console.error(problem);
if (problems.length > 0) process.exitCode = 1;
else
  console.log(
    `${ids.length} packages, ${[...built.values()].reduce((sum, one) => sum + megabytes(one), 0).toFixed()} MB unpacked`,
  );
