import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, test } from "vitest";
import { licenceOf } from "./libraries-build.ts";
import { licenceIn, recognised, together } from "./licences.ts";

const MIT = `Copyright (c) 2026 Ada

Permission is hereby granted, free of charge, to any person obtaining a copy of this software …
The above copyright notice and this permission notice shall be included in all copies …`;
const BSD = `Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met: …`;
const ISC = `Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above copyright notice …`;

const dir = mkdtempSync(join(tmpdir(), "licences-"));
afterAll(() => rmSync(dir, { recursive: true }));

test("the usual texts are known by what only they say", () => {
  expect(recognised(MIT)).toBe("MIT");
  expect(recognised(`${MIT}\nExcept as contained in this notice, the name of …`)).toBe("X11");
  expect(recognised(BSD)).toBe("BSD-2-Clause");
  expect(recognised(`${BSD}\n * Neither the name of\n * Ada nor …`)).toBe("BSD-3-Clause");
  expect(recognised(ISC)).toBe("ISC");
  expect(recognised("Boost Software License - Version 1.0 - August 17th, 2003")).toBe("BSL-1.0");
  expect(recognised("Apache License\n   Version 2.0, January 2004")).toBe("Apache-2.0");
  // Which of its versions may be taken is not in its text.
  expect(recognised("GNU LESSER GENERAL PUBLIC LICENSE Version 2.1")).toBeUndefined();
});

test("a library's own word goes before its text, and one unknown text leaves no name", () => {
  expect(licenceIn(dir)).toEqual({});
  writeFileSync(join(dir, "LICENSE-MIT"), MIT);
  writeFileSync(join(dir, "NOTICE"), "By Ada.");
  writeFileSync(join(dir, "licensing.md"), "How to ask.");
  expect(licenceIn(dir).name).toBe("MIT");
  expect(licenceIn(dir).text).toContain("By Ada.");
  expect(licenceIn(dir, "MIT OR Apache-2.0").name).toBe("MIT OR Apache-2.0");
  writeFileSync(join(dir, "COPYING"), "Ask Ada.");
  expect(licenceIn(dir).name).toBeUndefined();
});

test("several licences of a package are a list that promises nothing more", () => {
  const said = "MIT, ISC (its package does not say whether all hold or one can be chosen)";
  const bare = mkdtempSync(join(dir, "bare-"));
  expect(licenceIn(bare, ["MIT", "ISC", "MIT"])).toEqual({ name: said });
  expect(licenceOf({ name: "a", path: bare, source: dir, license: ["MIT", "ISC"] }).name).toBe(
    said,
  );
  expect(licenceIn(bare, ["MIT"])).toEqual({ name: "MIT" });
  expect(licenceIn(bare, [])).toEqual({});
});

test("what is bundled together has every licence", () => {
  const mit = { of: "a 1", licence: { name: "MIT", text: "M\n" } };
  expect(together([mit])).toEqual(mit.licence);
  const both = together([mit, { of: "b 2", licence: { name: "MIT OR ISC" } }]);
  expect(both.name).toBe("MIT AND (MIT OR ISC)");
  expect(both.text).toMatch(/^a 1: MIT\n\nM\n[\s\S]*b 2: MIT OR ISC\n\nIt has no text/);
  expect(together([mit, { of: "c", licence: {} }]).name).toBeUndefined();
});
