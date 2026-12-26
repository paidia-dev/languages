/**
 * Libraries that a site adds to a language (docs/plan.md L61), in the browser: a published one and
 * one of the site's own, in a run and in the editor, of the languages whose programs and libraries
 * are `blob:` URLs only in a browser: JavaScript, Gleam and Scala. `checks.<id>-libraries` asks more
 * of every language that takes libraries, under Node.js.
 */
import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

interface Case {
  id: string;
  file: string;
  program: string;
  prints: string;
  /** None where the package has no hover. */
  hover?: { at: string; says: string };
}

const CASES: Case[] = [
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
  {
    id: "gleam-libraries",
    file: "main.gleam",
    // `count` counts its calls in its own JavaScript module.
    program: [
      "import gleam/io",
      "import gleam/json",
      "import greeting/polite",
      "",
      "pub fn main() {",
      '  let said = json.string(polite.hello("Ada"))',
      '  json.object([#("said", said), #("count", json.int(polite.count()))])',
      "  |> json.to_string",
      "  |> io.println",
      "}",
      "",
    ].join("\n"),
    prints: '{"said":"Good day, Ada!","count":1}',
    hover: { at: "hello(", says: "Greets someone by name." },
  },
  {
    id: "scala-libraries",
    file: "Main.scala",
    program: [
      "import fansi.Color",
      "import greeting.polite.{greet, Tone}",
      "",
      "@main def main(): Unit =",
      '  println(Color.Red(greet("Ada", Tone.Warm)).plainText)',
      "",
    ].join("\n"),
    prints: "Dear Ada, hello!",
  },
];

for (const { id, file, program, prints, hover } of CASES)
  test(`${id}: a published library and the site's own, in a run and in the editor`, async ({
    page,
    browserName,
  }) => {
    test.skip(
      id === "scala-libraries" && browserName === "webkit",
      "the compiler's module is too slow in WebKit (L30)",
    );
    test.skip(!hasPackage(id), `${id} is not in the e2e directory (PLAYGROUND_PACKAGES)`);
    test.setTimeout(240_000);
    await openHarness(page);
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

    if (hover) {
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
    }
    await expect(page.locator(`#editor-${id} .cm-lintRange-error`)).toHaveCount(0);
  });
