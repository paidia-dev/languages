import { expect, it } from "vitest";
import type { Library } from "../libraries.ts";
import { packagesOf, readZip, split, writeZip } from "./jar.ts";
import { explain } from "./site.ts";
import { joinZips } from "./zip.ts";

const bytes = (text: string) => new TextEncoder().encode(text);

it("splits a jar into what programs compile against and what they are linked with", () => {
  const files = new Map(
    ["META-INF/x.tasty", "a/B.tasty", "a/B.class", "a/B$C.class", "a/B.sjsir", "a/J.class"].map(
      (path) => [path, bytes(path)],
    ),
  );
  const { types, code } = split(files);
  expect([...types.keys()]).toEqual(["a/B.tasty", "a/J.class"]);
  expect([...code.keys()]).toEqual(["a/B.sjsir"]);
  expect(packagesOf(["a/B.tasty", "a/b/C.tasty", "d/e/F.tasty"])).toEqual(["a", "d.e"]);
});

it("joins zip files into one", () => {
  const [one, two] = [new Map([["a", bytes("1")]]), new Map([["b/ä", bytes("22")]])];
  const joined = Buffer.concat(joinZips([one, two].map((f) => Uint8Array.from(writeZip(f)))));
  expect([...readZip(joined)].map(([path, data]) => [path, data.length])).toEqual([
    ["a", 1],
    ["b/ä", 2],
  ]);
});

it("says what there is where an import finds nothing, and that a library's macro does not run", () => {
  const libraries = [{ name: "fansi", modules: ["fansi"] }] as Library[];
  const at = (message: string, line: number, start: number, end: number) => ({
    message,
    range: { start: { line, character: start }, end: { line, character: end } },
  });
  const said = (...diagnostics: ReturnType<typeof at>[]) =>
    explain(diagnostics, "import fansy.Color\nval a = fansy.b", libraries).map((d) => d.message);
  expect(said(at("Not found: fansy", 0, 7, 12), at("Not found: fansy", 1, 8, 13))).toEqual([
    "Not found: fansy\n\nThis playground has fansi, besides Scala's own.",
    "Not found: fansy",
  ]);
  expect(
    said(
      at("Scala.js macro entry point is not linked: a.B$#a.B.c()", 1, 4859, 4870),
      at("Read.scala:1: no", 0, 0, 0),
    ),
  ).toEqual([
    "The program uses a.B, a macro of a library, and those do not run in this playground.",
  ]);
});
