import { expect, test } from "vitest";
import { type Packages, program, type Support } from "./sources.ts";

const NONE: Packages = { files: {}, packages: [] };
const SUPPORT: Support = {
  start: "// start",
  files: { "/packages/playground.path/path.dart": "// ours" },
  packages: [{ name: "playground.path", languageVersion: "3.4" }],
};
const FILES = "import 'dart:io';\nvoid main() => File('a').existsSync();\n";

test("a program is compiled alone", () => {
  const text = "import 'dart:io';\nvoid main() => stdout.write('a');\n";
  expect(program(text, NONE, SUPPORT)).toEqual({
    files: { "/main.dart": text },
    main: "/main.dart",
  });
});

test("one that uses files is started by what holds them", () => {
  const { files, main, packages } = program(FILES, NONE, SUPPORT);
  expect(main).toBe("/start.dart");
  expect(Object.keys(files).sort()).toEqual([
    "/main.dart",
    "/package_config.json",
    "/packages/playground.path/path.dart",
    "/start.dart",
  ]);
  expect(JSON.parse(files[packages ?? ""] ?? "").packages[0]).toEqual({
    name: "playground.path",
    rootUri: "file:///packages/playground.path",
    packageUri: "",
    languageVersion: "3.4",
  });
});

test("a site's package is beside ours of the same name", () => {
  const site: Packages = {
    files: { "/packages/path/path.dart": "// theirs" },
    packages: [{ name: "path", languageVersion: "3.9" }],
  };
  const { files, packages } = program(FILES, site, SUPPORT);
  expect(files).toMatchObject({ ...site.files, ...SUPPORT.files });
  const names = JSON.parse(files[packages ?? ""] ?? "").packages.map(
    (p: { name: string }) => p.name,
  );
  expect(names).toEqual(["path", "playground.path"]);
});
