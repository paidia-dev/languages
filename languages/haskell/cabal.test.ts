import { expect, test } from "vitest";
import { cutStanzas } from "./cabal.ts";

const tools = new Set(["hsc2hs", "ghc"]);
const cut = (text: string) => cutStanzas(text, "pkg", tools);

test("test suites, benchmarks and executables go, in any case", () => {
  const out = cut(`name: pkg
version: 1

library
  build-depends: base

Test-Suite spec
  type: exitcode-stdio-1.0
  build-depends: base, tasty

BENCHMARK bench
  build-depends: criterion

executable tool
  build-depends: base
`);
  expect(out).toContain("library\n  build-depends: base");
  expect(out).not.toMatch(/tasty|criterion|spec|bench|tool/i);
});

test("a named library nobody mentions goes, and one only it mentioned", () => {
  const out = cut(`name: pkg
library
  build-depends: base, pkg:inner

library inner
  build-depends: base, deeper

library deeper
  build-depends: base

library unused
  build-depends: base, other

library other
  build-depends: base

test-suite t
  build-depends: base, unused
`);
  expect(out).toContain("library inner");
  expect(out).toContain("library deeper");
  expect(out).not.toContain("library unused");
  expect(out).not.toContain("library other");
});

test("a comment is not a mention, and a line that looks like a stanza in one is not a stanza", () => {
  const out = cut(`name: pkg
-- executable fake
library
  -- build-depends: pkg:inner
  build-depends: base

library inner
  build-depends: base
`);
  expect(out).not.toContain("library inner");
  expect(out).toContain("-- executable fake");
});

test("a tool the engine lacks is dropped from build-tool-depends, and the field when none is left", () => {
  const out = cut(`name: pkg
library
  build-tool-depends: alex:alex >=3, hsc2hs:hsc2hs
  build-depends: base

library other
  build-tool-depends:
    happy:happy,
    hspec-discover:hspec-discover
  build-depends: base
  exposed-modules: X
`);
  expect(out).toContain("build-tool-depends: hsc2hs:hsc2hs");
  expect(out).not.toMatch(/alex|happy|hspec/);
});

test("a field after a continued build-tool-depends stays", () => {
  const out = cut(`name: pkg
library
  build-tool-depends:
    alex:alex
  exposed-modules: A
`);
  expect(out).toContain("exposed-modules: A");
  expect(out).not.toContain("build-tool-depends");
});

test("braces instead of layout, and a package without a library, are errors that name the package", () => {
  expect(() => cut("name: pkg\nlibrary {\n  build-depends: base\n}\n")).toThrow(
    /pkg: stanza library uses braces/,
  );
  expect(() => cut("name: pkg\nexecutable e\n  build-depends: base\n")).toThrow(/pkg: no library/);
});

test("an unreadable tool names the package and the stanza", () => {
  expect(() =>
    cut("name: pkg\nlibrary\n  build-tool-depends: :::\n  build-depends: base\n"),
  ).toThrow(/pkg: stanza library: cannot read the tool/);
});

test("CRLF files are read", () => {
  const out = cut(
    "name: pkg\r\nlibrary\r\n  build-depends: base\r\ntest-suite t\r\n  build-depends: tasty\r\n",
  );
  expect(out).not.toContain("tasty");
  expect(out).toContain("library");
});
