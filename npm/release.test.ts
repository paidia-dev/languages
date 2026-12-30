import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  asksForSource,
  type Built,
  CDN_LIMIT,
  type Facts,
  type Manifest,
  readme,
} from "./package.ts";
import {
  differences,
  documents,
  hasUnpublished,
  integrity,
  notes,
  prepare,
  type Release,
  type Rows,
  released,
  releaseProblems,
  type Staged,
  staged,
  sumsOf,
  withoutUnpublished,
} from "./release.ts";

import releases from "./releases.json" with { type: "json" };

const manifest: Manifest = {
  id: "lua",
  name: "Lua",
  version: "5.5.1",
  license: "(MIT OR Apache-2.0) AND MIT",
  aliases: ["lu"],
  outputs: [
    { id: "run", options: [{ id: "level", values: [{ id: "0" }, { id: "1" }] }] },
    { id: "bytecode" },
  ],
  workers: [],
};
const built = (path: string, changes: Partial<Manifest> = {}): Map<string, Built> =>
  new Map([
    [
      "lua",
      {
        path: `packages/lua.${path}`,
        files: ["lua.LICENSE", "manifest.json"],
        manifest: { ...manifest, ...changes },
        integrity: "sha256-x",
        bytes: 1e6,
      },
    ],
  ]);
const next = (rows: Rows, ...[to, framework = "1.0.0", asked = new Map()]: Later) =>
  prepare(rows, to, "npm-2027-02-01", framework, asked);
type Later = [to: Map<string, Built>, framework?: string, asked?: Parameters<typeof prepare>[4]];

describe("the version of a language's package", () => {
  const first = prepare({}, built("a"), "npm-2027-01-31", "1.0.0", new Map());

  it("is 1.0.0 at first, and stays while the package's files do", () => {
    expect(first["lua"]).toMatchObject({
      version: "1.0.0",
      release: "npm-2027-01-31",
      needs: "^1.0.0",
    });
    expect(next(first, built("a"), "1.4.0")).toEqual(first);
    expect(() => released(next(first, built("a")), "npm-2027-02-01")).toThrow("no row");
  });

  // A patch installs wherever the version before it did: it needs no newer framework.
  it.each<[string, string, string, ...Later]>([
    ["1.0.1", "^1.0.0", "a mend", built("b")],
    ["1.0.1", "^1.0.0", "a patch of the framework that changes its files", built("b"), "1.0.3"],
    ["1.1.0", "^1.4.0", "a minor version of the framework that does", built("b"), "1.4.2"],
    ["1.1.0", "^1.0.0", "another toolchain", built("b", { version: "5.5.2" })],
    ["1.1.0", "^1.0.0", "one more alias", built("b", { aliases: ["lu", "l"] })],
    ["2.0.0", "^1.0.0", "no alias any more", built("b", { aliases: [] })],
    [
      "2.0.0",
      "^1.0.0",
      "an option without a value",
      built("b", { outputs: [{ id: "run" }, { id: "bytecode" }] }),
    ],
    ["2.0.0", "^2.1.0", "the next major version of the framework", built("a"), "2.1.0"],
    [
      "1.0.1",
      "^1.0.0",
      "being named, with the same files",
      built("a"),
      "1.4.0",
      new Map([["lua", undefined]]),
    ],
    [
      "2.0.0",
      "^1.0.0",
      "being named with a level",
      built("b"),
      "1.0.0",
      new Map([["lua", "major"]]),
    ],
  ])("is %s and needs %s after 1.0.0 for %s", (version, needs, _, ...later) => {
    expect(next(first, ...later)["lua"]).toMatchObject({
      version,
      needs,
      release: "npm-2027-02-01",
    });
  });

  it("takes a release candidate of the framework as it is", () => {
    const candidate = prepare({}, built("a"), "npm-2027-01-31", "1.0.0-rc.2", new Map());
    expect(candidate["lua"]?.needs).toBe("^1.0.0-rc.2");
  });

  it("moves by no smaller step than what changed takes, also by hand", () => {
    const patch = new Map([["lua", "patch"]] as const);
    expect(next(first, built("b"), "1.0.0", patch)["lua"]?.version).toBe("1.0.1");
    expect(() => next(first, built("b"), "1.4.0", patch)).toThrow(
      "lua=patch: what changed takes a minor",
    );
  });

  it("goes with one tag once", () => {
    expect(() => prepare(first, built("b"), "npm-2027-01-31", "1.0.0", new Map())).toThrow(
      "already",
    );
    expect(() => prepare(first, built("b"), "v1.0.0", "1.0.0", new Map())).toThrow(
      "no release's tag",
    );
  });

  it("is refused for a package that is not its row's", () => {
    const [[id, row]] = released(first, "npm-2027-01-31") as [[string, Rows[string] & object]];
    const contents = {
      name: "@paidia/lang-lua",
      version: "1.0.0",
      peerDependencies: { "@paidia/core": "^1.0.0" },
    };
    const [same, other] = ["a", "b"].map((path) => built(path).get("lua") as Built) as [
      Built,
      Built,
    ];
    expect(differences(id, row, same, contents)).toEqual([]);
    expect(differences(id, row, other, contents)).toEqual([
      "lua: its files: packages/lua.b, and its row says packages/lua.a",
    ]);
  });
});

describe("what waits on npm for approval", () => {
  const rows = released(
    prepare({}, built("a"), "npm-2027-01-31", "1.0.0", new Map()),
    "npm-2027-01-31",
  );
  const bytes = (text: string) => new TextEncoder().encode(text);
  const lua: Staged = {
    id: "1",
    packageName: "@paidia/lang-lua",
    version: "1.0.0",
    tag: "latest",
  };
  const compare = (items: Staged[], download = "built", published?: string) =>
    staged(
      rows,
      items,
      () => bytes("built"),
      () => bytes(download),
      () => published && integrity(bytes(published)),
    );

  it("is approved only where its archive is the one built here", () => {
    expect(compare([lua])).toEqual({
      same: ["@paidia/lang-lua@1.0.0 1"],
      done: [],
      standIns: [],
      wrong: [],
    });
    expect(compare([lua], "other").wrong).toEqual([
      "@paidia/lang-lua@1.0.0 1: its archive is not the one built here",
    ]);
    expect(compare([]).wrong).toEqual(["@paidia/lang-lua@1.0.0: not staged"]);
  });

  it("is under the dist-tag `latest`", () => {
    const { tag: _, ...untagged } = lua;
    expect(compare([{ ...lua, tag: "next" }])).toEqual({
      same: [],
      done: [],
      standIns: [],
      wrong: ["@paidia/lang-lua@1.0.0 1: its dist-tag is next, not latest"],
    });
    expect(compare([untagged]).wrong).toEqual([
      "@paidia/lang-lua@1.0.0 1: its dist-tag is not given, not latest",
    ]);
  });

  it("is right where it is published with the archive built here, and wrong with another", () => {
    expect(compare([], "", "built")).toEqual({
      same: [],
      done: ["@paidia/lang-lua@1.0.0"],
      standIns: [],
      wrong: [],
    });
    expect(compare([], "", "other").wrong).toEqual([
      "@paidia/lang-lua@1.0.0: published, and its archive is not the one built here",
    ]);
  });

  it("names a staged version of a language that the tag does not publish", () => {
    const more = [
      lua,
      { ...lua, id: "2", version: "9.0.0" },
      { ...lua, id: "3", packageName: "@paidia/core" },
    ];
    expect(compare(more).wrong).toEqual([
      "@paidia/lang-lua@9.0.0 2: staged, and the tag publishes no such version",
    ]);
  });

  it("may be the stand-in that holds a new name", () => {
    const standIn = { ...lua, id: "2", version: "0.0.0-name", tag: "next" };
    expect(compare([lua, standIn])).toEqual({
      same: ["@paidia/lang-lua@1.0.0 1"],
      done: [],
      standIns: ["@paidia/lang-lua@0.0.0-name 2"],
      wrong: [],
    });
    // It takes no version's place.
    expect(compare([standIn]).wrong).toEqual(["@paidia/lang-lua@1.0.0: not staged"]);
  });
});

describe("the draft on GitHub", () => {
  const rows = prepare({}, built("a"), "npm-2027-01-31", "1.0.0", new Map());
  const bytes = (text: string) => new TextEncoder().encode(text);
  const made = {
    text: notes(released(rows, "npm-2027-01-31")),
    sums: sumsOf(["paidia-lang-lua-1.0.0.tgz", "paidia-lang-go-1.0.0.tgz"], bytes),
  };
  const draft: Release = { body: made.text, assets: ["SHA512SUMS"], sums: made.sums };

  it("has the text and the sums that are made here", () => {
    expect(releaseProblems(draft, made)).toEqual([]);
    // As GitHub's editor saves it.
    const saved = made.text.trimEnd().replaceAll("\n", "\r\n");
    expect(releaseProblems({ ...draft, body: saved }, made)).toEqual([]);
    expect(made.sums.split("\n").map((line) => line.slice(128))).toEqual([
      "  paidia-lang-go-1.0.0.tgz",
      "  paidia-lang-lua-1.0.0.tgz",
      "",
    ]);
  });

  it("is wrong with another text, other sums, another file, or where there is none", () => {
    expect(releaseProblems({ ...draft, body: made.text.replace("5.5.1", "5.5.2") }, made)).toEqual([
      expect.stringMatching(
        /^the text of the release on GitHub .* from its line 3: .* 5\.5\.2 \|$/,
      ),
    ]);
    expect(releaseProblems({ ...draft, body: `${made.text}more` }, made)).toHaveLength(1);
    expect(releaseProblems({ ...draft, body: "" }, made)).toHaveLength(1);
    expect(releaseProblems({ ...draft, sums: made.sums.replace(/^./, "x") }, made)).toEqual([
      "SHA512SUMS of the release on GitHub is not that of the archives built here",
    ]);
    expect(releaseProblems({ ...draft, assets: ["SHA512SUMS", "a.tgz"] }, made)).toHaveLength(1);
    expect(releaseProblems({ ...draft, assets: [], sums: undefined }, made)).toHaveLength(1);
    expect(releaseProblems(undefined, made)).toHaveLength(1);
  });
});

describe("a sentence that is true only until the first release", () => {
  it("goes with its markers, and leaves the text around it whole", () => {
    expect(
      withoutUnpublished("A.<!-- unpublished --> Not\nyet.<!-- /unpublished --> B.\n\nC.\n"),
    ).toBe("A. B.\n\nC.\n");
    expect(
      withoutUnpublished("A.\n\n<!-- unpublished -->\nNot\nyet.\n<!-- /unpublished -->\n\nB.\n"),
    ).toBe("A.\n\nB.\n");
  });

  it("is in no document once npm/releases.json names a release, and before that between two markers", () => {
    const marked = documents()
      .map((path) => [path, readFileSync(path, "utf8")] as const)
      .filter(([, text]) => hasUnpublished(text));
    if (Object.keys(releases).length > 0) expect(marked.map(([path]) => path)).toEqual([]);
    for (const [path, text] of marked) {
      expect(hasUnpublished(withoutUnpublished(text)), path).toBe(false);
      // A line that a comment begins is HTML to its end: Markdown in it would stand there as written.
      expect(text, path).not.toMatch(/^ {0,3}<!-- \/?unpublished -->[^\n]/m);
    }
  });
});

describe("a package's README", () => {
  const facts: Facts = { id: "lua", directory: "languages/lua", framework: "1.0.0" };
  const one = built("a").get("lua") as Built;

  it("names jsDelivr up to its limit, and the site's own server beyond", () => {
    expect(readme("@paidia/lang-lua", "1.2.3", one, facts)).toContain(
      "https://cdn.jsdelivr.net/npm/@paidia/lang-lua@1.2.3/cdn/ sha256-x",
    );
    const large = readme("@paidia/lang-lua", "1.2.3", { ...one, bytes: CDN_LIMIT + 1 }, facts);
    expect(large).not.toContain("cdn.jsdelivr.net");
    expect(large).toContain("Serve it from your own server");
  });

  it("says how a site lets a package draw that has a renderer", () => {
    const manifest = { ...one.manifest, id: "lua", renderers: [{}] };
    const text = readme("@paidia/lang-lua", "1.2.3", { ...one, manifest }, facts);
    expect(text).toContain("--renderers lua node_modules/@paidia/lang-lua");
    expect(text).toContain("/paidia/element/sandbox.js");
  });
});

it.each([
  ["(MIT OR Apache-2.0) AND MPL-2.0", true],
  ["(MIT OR Apache-2.0) AND GPL-2.0-only WITH Classpath-exception-2.0", true],
  ["LGPL-2.1-only WITH OCaml-LGPL-linking-exception AND MIT", true],
  ["PHP-3.01 AND (GPL-3.0-or-later WITH Bison-exception-2.2) AND MIT", false],
  ["(MIT OR Apache-2.0) AND BSD-3-Clause", false],
])("%s asks for the source: %s", (license, asks) => {
  expect(asksForSource(license)).toBe(asks);
});
