import { expect, test } from "vitest";
import { type Import, link } from "./library.ts";
import type { ModuleSpace } from "./module.ts";

/** A space that keeps the texts, each with the URL `m:<number>`, from 0. */
function space(): ModuleSpace & { texts: string[] } {
  const texts: string[] = [];
  return {
    texts,
    add: (source) => `m:${texts.push(source) - 1}`,
    load: (url) => Promise.resolve(url),
    close: () => {},
  };
}

const imports = (program: string): Import[] =>
  [...program.matchAll(/"([^"]+)"/g)].map((m) => ({
    specifier: m[1] ?? "",
    start: m.index,
    end: m.index + m[0].length,
  }));

const code = {
  entries: { preact: "paidia-0.js", "preact/hooks": "paidia-1.js" },
  chunks: {
    "paidia-0.js": 'export * from "./paidia-2.js";',
    "paidia-1.js": 'import { o } from "./paidia-2.js"; const later = "./other.js";',
    "paidia-2.js": "export const o = 1;",
  },
};

test("an import of a library is its URL, and two that share a chunk have the one", () => {
  const program = 'import { h } from "preact"; import "preact/hooks"; import "lodash";';
  const into = space();
  expect(link(program, imports(program), code, into)).toBe(
    'import { h } from "m:2"; import "m:1"; import "lodash";',
  );
  expect(into.texts).toEqual([
    "export const o = 1;",
    'import { o } from "m:0"; const later = "./other.js";',
    'export * from "m:0";',
  ]);
});

test("a chunk is added only when something asks for it", async () => {
  const into = space();
  const program = 'import "constructor";';
  expect(link(program, imports(program), code, into)).toBe(program);
  expect(into.texts).toEqual([]);
  const load = (globalThis as unknown as Record<string, (chunk: string) => Promise<unknown>>)[
    "paidia:import"
  ];
  expect(await load?.("paidia-2.js")).toBe("m:0");
});
