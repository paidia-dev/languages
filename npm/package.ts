/**
 * What this repository adds to the npm package that the framework makes of a language
 * (`lib.mkLanguageNpm`: `package.json`, `README.md` and `cdn/`, a built directory with the one
 * language in it), docs/plan.md L74:
 *
 *   node npm/package.ts <directory> '{ "id": "lua", "directory": "languages/lua", … }'
 *
 * - `package.json`: where the source is and is reported on, and the framework it needs, as a peer that
 *   is optional: npm installs none for it, as a page may have the framework from a CDN, and refuses to
 *   install the package beside a `@paidia/core` outside the range. No dependency and no script.
 * - `README.md`: from `npm install` to a playground on a page, and what licences hold.
 * - `LICENSE-MIT` and `LICENSE-APACHE`, of the package's own code. The texts for what it bundles are
 *   in the language's package, beside its files, so that every site that serves it has them.
 */
import { createHash } from "node:crypto";
import { copyFileSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const REPOSITORY = "https://github.com/paidia-dev/languages";
const FRAMEWORK = "https://github.com/paidia-dev/paidia";

/**
 * jsDelivr answers 403 for a package whose files, unpacked, are more than this ("Package size exceeded
 * the configured limit of 150 MB"). Measured on 2026-12-25: 154.7 million bytes are served, 159.2 are
 * not, and the archive's size does not count.
 */
export const CDN_LIMIT = 150 * 1024 * 1024;

/** What modules/dev/npm.nix knows of a package. */
export interface Facts {
  id: string;
  /** Its directory here. */
  directory: string;
  /** The framework's version in flake.lock. */
  framework: string;
  /** Its row in npm/releases.json, once it has one. */
  row?: Row;
}

/** What npm/releases.json says of a package: how it was last published. */
export interface Row {
  version: string;
  /** The tag whose workflow publishes that version. */
  release: string;
  /** The versions of `@paidia/core` it needs. */
  needs: string;
  /** The manifest's version. */
  toolchain: string;
  /** `packages/<id>.<hash>`, whose hash is that of all the language's files. */
  package: string;
  /** What a page can name of it (`names`, npm/release.ts). */
  names: string[];
}

/** The parts of `manifest.json` that are read here. */
export interface Manifest {
  id: string;
  name: string;
  version: string;
  description?: string;
  license: string;
  aliases?: string[];
  outputs: { id: string; options?: { id: string; values: { id: string }[] }[] }[];
  renderers?: unknown[];
  workers: {
    variants: {
      files: { path: string; hash: string; encoding?: string; parts?: { hash: string }[] }[];
    }[];
  }[];
}

/** A package as it lies in a directory. */
export interface Built {
  /** `packages/<id>.<hash>`. */
  path: string;
  /** Its files and directories, without what is below them. */
  files: string[];
  manifest: Manifest;
  /** The integrity of `index.json`, by which a page pins it all. */
  integrity: string;
  /** The bytes of all files, unpacked. */
  bytes: number;
}

const json = (path: string) => JSON.parse(readFileSync(path, "utf8"));

/** The bytes of all files below a directory. */
function bytesOf(directory: string): number {
  let bytes = 0;
  for (const file of readdirSync(directory, { recursive: true, withFileTypes: true }))
    if (file.isFile()) bytes += statSync(join(file.parentPath, file.name)).size;
  return bytes;
}

export function read(directory: string): Built {
  const cdn = join(directory, "cdn");
  const index = readFileSync(join(cdn, "index.json"));
  const [entry, ...others] = JSON.parse(index.toString()).packages as { path: string }[];
  if (entry === undefined || others.length > 0)
    throw new Error(`${directory} holds no one language`);
  const path = entry.path.replace(/\/$/, "");
  return {
    path,
    files: readdirSync(join(cdn, path)).sort(),
    manifest: json(join(cdn, path, "manifest.json")),
    integrity: `sha256-${createHash("sha256").update(index).digest("base64")}`,
    bytes: bytesOf(directory),
  };
}

/** The files that hold licences, notices, or the word where a source is, by name. */
export const isNotice = (file: string) => /licen[cs]e|copying|notice/i.test(file) || isSource(file);
export const isSource = (file: string) => /[.-]source\.(?:txt|tar\.\w+)$/i.test(file);

/**
 * Whether a licence in an SPDX expression asks whoever passes on a program to say where its source is.
 * The exceptions of Bison and of GCC let go of that for what those tools put into a program.
 */
export const asksForSource = (license: string) =>
  license
    .split(/ AND |[()]/)
    .some(
      (part) =>
        /^(?:A?GPL|LGPL|MPL|EPL|CPL|CDDL|EUPL|CECILL)-/.test(part.trim()) &&
        !/ WITH (?:Bison|GCC)-exception/.test(part),
    );

/**
 * The versions of the framework that a package takes: from the minor version it was built and tested
 * with to the next major one. A patch of the framework adds nothing that a package could need, so it
 * does not raise that floor, and a release candidate is its own floor. A package whose files are those
 * of its row keeps that row's.
 */
export const needed = (framework: string, path: string, row?: Row) =>
  row?.package === path && majorOf(row.needs) === majorOf(framework)
    ? row.needs
    : `^${framework.includes("-") ? framework : framework.replace(/\.\d+$/, ".0")}`;
export const majorOf = (range: string) => /\d+/.exec(range)?.[0];

export function packageJson(given: Record<string, unknown>, built: Built, facts: Facts) {
  const { files, keywords, ...rest } = given as { files: string[]; keywords: string[] };
  return {
    ...rest,
    keywords: [...new Set([...keywords, ...(built.manifest.aliases ?? [])])],
    homepage: `${REPOSITORY}#readme`,
    bugs: `${REPOSITORY}/issues`,
    // In the form in which npm checks its provenance.
    repository: { type: "git", url: `git+${REPOSITORY}.git`, directory: facts.directory },
    publishConfig: { access: "public" },
    files: [...files, "LICENSE-MIT", "LICENSE-APACHE"],
    peerDependencies: { "@paidia/core": needed(facts.framework, built.path, facts.row) },
    peerDependenciesMeta: { "@paidia/core": { optional: true } },
  };
}

const list = (files: readonly string[]) => files.map((file) => `\`${file}\``).join(", ");

export function readme(name: string, version: string, built: Built, facts: Facts): string {
  const { manifest } = built;
  const size = built.bytes / 1e6;
  const megabytes = size < 1 ? size.toFixed(1) : Math.round(size);
  const notices = built.files.filter((file) => isNotice(file) && !isSource(file));
  const sources = built.files.filter(isSource);
  const tag = facts.row?.package === built.path ? facts.row.release : "main";
  const tree = `${REPOSITORY}/tree/${tag}`;
  // A script of the package draws only on a site that lets it.
  const draws = (manifest.renderers ?? []).length > 0;
  return `# ${name}

${manifest.description ?? manifest.name}

This is ${manifest.name} (${manifest.version}) as a language package for [Paidia](${FRAMEWORK}), code playgrounds that run
in the reader's browser.

## On a site

\`\`\`sh
npm install @paidia/core ${name}
npx paidia site public/paidia --base /paidia/ ${draws ? `--renderers ${manifest.id} ` : ""}node_modules/${name}
\`\`\`

The second command writes a directory for your site to serve, here at \`/paidia/\`. Name every language of
the site in that one command.${
    draws
      ? ` A script of this package draws its pictures, and \`--renderers\` lets it run. Read [what that
opens](${FRAMEWORK}/blob/main/docs/sandbox.md#renderers). Without it, words stand in place of each picture.`
      : ""
  } Then, on a page:

\`\`\`html
<script type="module" src="/paidia/element/${draws ? "sandbox" : "define"}.js"></script>
<paidia-playground language="${manifest.id}">
…
</paidia-playground>
\`\`\`

[Putting playgrounds on a site](${FRAMEWORK}/blob/main/docs/sites.md) goes on from there, and
[hosts](${FRAMEWORK}/blob/main/docs/hosts.md) has the headers for each web server.

## From a CDN

${
  built.bytes > CDN_LIMIT
    ? `The package is ${megabytes} MB unpacked, and jsDelivr serves none over 150 MiB. Serve it from your own server, as above.`
    : `A page [with no build](${FRAMEWORK}/blob/main/docs/cdn.md) names the package on
the script tag, with the hash of this version's \`cdn/index.json\`:

    data-sources="https://cdn.jsdelivr.net/npm/${name}@${version}/cdn/ ${built.integrity}"

The package is ${megabytes} MB unpacked. A reader downloads what a playground needs, compressed.${
        draws ? " There, words stand in place of each picture." : ""
      }`
}

## Versions

The version is the package's own. A patch mends something, and installs wherever the version before it
did. A minor version brings another version of what it bundles or something new to name on a page, or
needs a newer minor version of Paidia. A major version takes something away that a page may name, or
needs the next major version of Paidia.

\`@paidia/core\` is a peer: npm refuses to install this package beside a version of it that the package
does not take. To move to a newer Paidia, name both in one \`npm install\`. When \`@paidia/core\` moves
alone, npm only warns and keeps this package as it is.

## Licences

\`${manifest.license}\`

- The package's own code: MIT OR Apache-2.0 (\`LICENSE-MIT\`, \`LICENSE-APACHE\`).
- What it bundles keeps its licences. Their texts are in \`cdn/${built.path}/\`: ${list(notices)}.
- ${sources.length > 0 ? `Where the source of what it bundles is: ${list(sources)}, in the same directory. ` : ""}How all of it is built: [${facts.directory}](${tree}/${facts.directory}) and
  [modules/languages](${tree}/modules/languages).
`;
}

if (import.meta.main) {
  const [directory, given] = process.argv.slice(2);
  if (directory === undefined || given === undefined)
    throw new Error("usage: package.ts <directory> <facts>");
  const facts = JSON.parse(given) as Facts;
  for (const file of ["LICENSE-MIT", "LICENSE-APACHE"])
    copyFileSync(join(import.meta.dirname, "..", file), join(directory, file));
  const path = join(directory, "package.json");
  const built = read(directory);
  const contents = packageJson(json(path), built, facts);
  writeFileSync(path, `${JSON.stringify(contents, null, 2)}\n`);
  const { name, version } = contents as unknown as { name: string; version: string };
  writeFileSync(join(directory, "README.md"), readme(name, version, built, facts));
}
