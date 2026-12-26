import { expect, test } from "vitest";
import { completion, documentationAt, hover, type Names } from "./names.ts";

const names: Names = {
  "": { mapAttrs: [3, "", "attrsets"], attrsets: [9], version: [6] },
  attrsets: { mapAttrs: [3, "Maps a set."], filterAttrs: [3, "Filters a set."] },
};
/** The labels and the hover at the `^` of a text, where a name alone can come from every `with`. */
function at(marked: string) {
  const offset = marked.indexOf("^");
  const text = marked.replace("^", "");
  return {
    labels: completion(names, text, offset).map((i) => i.label),
    hover: hover(names, text, offset, [text.lastIndexOf("with "), text.indexOf("with ")]),
  };
}
const ALL = ["mapAttrs", "attrsets", "version"];
const PART = ["mapAttrs", "filterAttrs"];

test("the names of lib follow its name, the reader's own name for it, and `with`", () => {
  expect(at("{ lib }: lib.mapA^").labels).toEqual(ALL);
  expect(at("lib.attrsets.^").labels).toEqual(PART);
  expect(at("let l = import <nixpkgs/lib>; in l.^").labels).toEqual(ALL);
  expect(at("with import <nixpkgs/lib>; mapA^").labels).toEqual(ALL);
  expect(at("{ lib }: with lib.attrsets; [ ^").labels).toEqual(PART);
});

test("what stands in the braces of a string is code", () => {
  for (const text of [`"a \${lib.^}"`, `''a ''' \${lib.^}''`, `"# \${lib.^}"`, "/* ' */ lib.^"])
    expect(at(text).labels, text).toEqual(ALL);
});

test("nothing is offered elsewhere", () => {
  for (const text of [
    "mapA^",
    "with lib; x.^",
    "lib.attrsets.mapAttrs.^",
    "mylib.^",
    "let lib = { a = 1; }; in lib.^",
    "1 # with lib; lib.^",
    "/* a\nlib.^ */ 1",
    '"lib.^"',
    "''\n  $${ ''${ lib.^''",
  ])
    expect(at(text).labels, text).toEqual([]);
});

test("hover has the documentation of the name it is on", () => {
  const documented = "`lib.attrsets.mapAttrs`\n\nMaps a set.";
  expect(at("lib.map^Attrs (n: v: v) { }").hover).toBe(documented);
  expect(at("lib.attrsets.^mapAttrs").hover).toBe(documented);
  expect(at("with lib; mapAttrs^ f").hover).toBe(documented);
  expect(at("lib.attr^sets.mapAttrs").hover).toBe("`lib.attrsets`");
  expect(at("mapAt^trs").hover).toBeNull();
  expect(at("let lib = { }; in lib.map^Attrs").hover).toBeNull();
  expect(at("{ lib.vers^ion = 1; }").hover).toBeNull();
  expect(at("/* lib.map^Attrs */ 1").hover).toBeNull();
  // One that the text binds comes from no `with`.
  expect(hover(names, "with lib; let mapAttrs = 1; in mapAttrs", 33, [])).toBeNull();
});

test("documentation is the comment just above, without the manual's marks", () => {
  const lines = `  /**
    Maps a set. {#maps}

    # Inputs

    \`f\`

    : A function.

    :::{.example}
      f 1
    :::
  */
  mapAttrs = 1;

  # No comment for documentation.
  other = 2;`.split("\n");
  expect(documentationAt(lines, 13)).toBe("Maps a set.\n\n# Inputs\n\n`f`\n\nA function.\n\n  f 1");
  expect(documentationAt(lines, 16)).toBe("");
});
