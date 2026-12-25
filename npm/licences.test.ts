import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { held, LIBRARIES, met, unsaid } from "./licences.ts";
import { unpack } from "./unpack.ts";

const OWN = "(MIT OR Apache-2.0)";
const MIT = "Permission is hereby granted, free of charge, to any person obtaining a copy";
const MPL = "Mozilla Public License Version 2.0";
const none = new Map<string, string>();
const says = (license: string, text = "", source = "", libraries = none) =>
  unsaid({ license, texts: new Map([["lua.LICENSE", text]]), source }, libraries);

describe("what a package says of what it bundles", () => {
  it("is the notice and the licence of each library that its files hold", () => {
    const bytes = gzipSync(Buffer.from("\0\0simdutf\0\0"));
    const libraries = held(unpack({ path: "lua.wasm", bytes }));
    expect([...libraries]).toEqual([["simdutf", "lua.wasm"]]);
    expect(says(OWN, "", "", libraries)).toEqual([
      "lua.wasm holds simdutf, whose notice is in no text",
      "lua.wasm holds simdutf, and its licence does not say MIT",
    ]);
    expect(says(`${OWN} AND MIT`, `simdutf\n${MIT}`, "", libraries)).toEqual([]);
  });

  it("is a licence for each part that a text lists, and the source of one that asks for it", () => {
    const list = `serde 1.0.228 MIT OR Apache-2.0\ncolored 2.2.0 MPL-2.0\n${MIT}\n${MPL}`;
    expect(says(`${OWN} AND MIT`, list)).toEqual([
      "its licence does not allow colored 2.2.0, MPL-2.0 (lua.LICENSE)",
      "its SOURCE.txt does not name colored 2.2.0, MPL-2.0",
    ]);
    expect(says(`${OWN} AND MIT AND MPL-2.0`, list, "colored 2.2.0: MPL-2.0")).toEqual([]);
  });

  it("is the text of each licence, one of those to choose from, and one that is allowed", () => {
    expect(says(`${OWN} AND ISC AND (MIT OR GPL-3.0-only)`, MIT)).toEqual([
      "it has no text of ISC",
    ]);
    expect(says(`${OWN} AND SSPL-1.0`)).toEqual(["npm/licences.ts has no text of SSPL-1.0"]);
    expect(says("MIT", MIT)).toEqual([
      "its licence does not begin with (MIT OR Apache-2.0), its own code's",
    ]);
  });

  it.each([
    ["HPND", "for any purpose with or without fee is hereby granted, provided that the above"],
    [
      "BSD-2-Clause",
      "Redistributions of source code must retain … used to endorse or promote products … POSSIBILITY OF SUCH DAMAGE",
    ],
    [
      "LicenseRef-Public-Domain",
      "This is free and unencumbered software released into the public domain. … dedicate any and all copyright interest in the software to the public domain",
    ],
  ])("is no text of %s that is another licence's", (licence, text) => {
    expect(says(`${OWN} AND ${licence}`, text)).toEqual([`it has no text of ${licence}`]);
  });

  it("is no notice where only the source is named", () => {
    const text = `${MIT} GNU Lesser General Public License Version 3, 29 June 2007`;
    const gmp = new Map([["GMP", "a.wasm"]]);
    expect(says(`${OWN} AND LGPL-3.0-or-later`, text, "GMP 6.3.0: LGPL-3.0-or-later", gmp)).toEqual(
      ["a.wasm holds GMP, whose notice is in no text"],
    );
  });

  it("is a source for each licence that asks for one", () => {
    const text = `GNU Lesser General Public License Version 3, 29 June 2007 ${MPL}`;
    const license = `${OWN} AND LGPL-3.0-or-later AND MPL-2.0`;
    expect(says(license, text, "gmp 6.3.0: LGPL-3.0-or-later")).toEqual([
      "its SOURCE.txt (modules/languages/_source.nix) names nothing under MPL-2.0",
    ]);
  });
});

it("binds AND tighter than OR, as SPDX does", () => {
  expect(met("MIT OR Apache-2.0 AND ISC", (one) => one === "MIT")).toBe(true);
  expect(met("(MIT OR Apache-2.0) AND ISC", (one) => one === "MIT")).toBe(false);
});

it("finds no library by a trace of another", () => {
  for (const { name, traces } of LIBRARIES)
    for (const trace of traces)
      expect([...held([{ path: "a", bytes: Buffer.from(trace) }]).keys()]).toEqual([name]);
});
