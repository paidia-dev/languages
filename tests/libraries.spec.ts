/**
 * Libraries that a site adds to a language (docs/plan.md L61), in the browser: a published one and
 * one of the site's own, in a run and in the editor. `checks.<id>-libraries` asks more of each
 * language, under Node.js. Here are a compiled language (Go), an interpreted one (Lua), and
 * JavaScript, whose modules are `blob:` URLs only in a browser.
 */
import { expect, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { FULL, hasPackage } from "./sites.ts";

const CASES = [
  {
    id: "go-libraries",
    file: "main.go",
    program: [
      "package main",
      "",
      'import (\n\t"fmt"\n\n\t"example.com/greeting/polite"\n\t"rsc.io/quote"\n)',
      "",
      'func main() { fmt.Println(quote.Hello(), polite.Hello("Ada")) }',
      "",
    ].join("\n"),
    prints: "Hello, world. Good day, Ada!",
    hover: { at: "Hello(),", says: "Hello returns a greeting." },
  },
  {
    id: "lua-libraries",
    file: "main.lua",
    program: [
      'local inspect = require("inspect")',
      'local greeting = require("greeting.polite")',
      'print(inspect({ greeting.hello("Ada") }))',
      "",
    ].join("\n"),
    prints: '{ "Good day, Ada!" }',
    hover: { at: "hello(", says: "Greets someone by name." },
  },
  {
    id: "javascript-libraries",
    file: "main.js",
    program: [
      'import { h } from "preact";',
      'import render from "preact-render-to-string";',
      'import { Greeting } from "greeting";',
      'const { useState } = await import("preact/hooks");',
      'console.log(render(h(Greeting, { name: "Ada" })), typeof useState);',
      "",
    ].join("\n"),
    prints: "<p>Good day, Ada!</p> function",
    hover: { at: "Greeting, {", says: "Greets one person." },
  },
];

for (const { id, file, program, prints, hover } of CASES)
  test(`${id}: a published library and the site's own, in a run and in the editor`, async ({
    page,
  }) => {
    test.skip(!hasPackage(id), `${id} is not in the e2e directory (PLAYGROUND_PACKAGES)`);
    test.setTimeout(240_000);
    await openPage(page, `${FULL}/`);
    await expect(page.locator("html[data-ready=true]")).toBeAttached();
    await page.evaluate((id) => window.harness.load(id), id);
    const uri = `playground:///${id}/${file}`;
    await page.evaluate(({ id, uri, program }) => window.harness.editor(id, uri, program), {
      id,
      uri,
      program,
    });

    // Twice: a run leaves nothing that the next one needs, or trips over.
    for (const _ of [1, 2]) {
      const ran = await page.evaluate(
        async ({ id, uri }) => {
          const { streamed, result } = await window.harness.run(id, uri);
          const text = streamed.map((i) => (i.data as { text?: string }).text ?? "").join("");
          return { status: result.status, text, items: JSON.stringify(result.items) };
        },
        { id, uri },
      );
      expect(ran.text, ran.items).toContain(prints);
      expect(ran.status).toBe("ok");
    }

    const before = program.slice(0, program.lastIndexOf(hover.at));
    const line = before.split("\n").length - 1;
    const character = before.length - before.lastIndexOf("\n");
    await expect
      .poll(
        async () =>
          JSON.stringify(
            await page.evaluate(
              ({ id, uri, line, character }) => window.harness.hover(id, uri, line, character),
              { id, uri, line, character },
            ),
          ),
        { timeout: 60_000 },
      )
      .toContain(hover.says);
    await expect(page.locator(`#editor-${id} .cm-lintRange-error`)).toHaveCount(0);
  });
