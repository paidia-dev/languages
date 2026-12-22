import { expect, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { expectLongPrint, LONG } from "./long-print.ts";
import { FULL, hasPackage } from "./sites.ts";

const SITE = FULL;
const URI = "playground:///fsharp/Program.fs";
const PROGRAM = [
  'let words = [ "F#"; "in"; "the"; "page" ]',
  'words |> List.map _.ToUpper() |> String.concat " " |> printfn "%s"',
  "",
].join("\n");

test.skip(
  !hasPackage("fsharp"),
  "the F# package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("F# runs programs, each in a runtime of its own, and answers the editor", async ({ page }) => {
  test.setTimeout(420_000);
  const violations: string[] = [];
  page.on("console", (m) => {
    // Firefox notes that X-Frame-Options yields to frame-ancestors (D18): by design.
    const text = m.text();
    if (
      /Content.Security.Policy|Refused to/i.test(text) &&
      !/Ignoring .x-frame-options./i.test(text)
    )
      violations.push(text);
  });
  await openPage(page, `${SITE}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  await page.evaluate(() => window.harness.load("fsharp"));
  await page.evaluate(({ uri, text }) => window.harness.editor("fsharp", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-fsharp");
  await expect(editor.locator(".pg-t-string, .pg-t-keyword").first()).toBeAttached();

  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /F# IN THE PAGE/, { timeout: 120_000 });
  const ran = JSON.parse((await editor.getAttribute("data-ran")) ?? "{}") as { status: string };
  expect(ran.status).toBe("ok");

  const run = (name: string, text: string, output = "run") =>
    page.evaluate(
      async ({ uri, text, output }) => {
        window.harness.open("fsharp", uri, text);
        const { streamed, result } = await window.harness.run("fsharp", uri, output);
        return {
          status: result.status,
          streamed: JSON.stringify(streamed),
          result: JSON.stringify(result),
        };
      },
      { uri: `playground:///fsharp/${name}.fs`, text, output },
    );

  // An exception that nothing catches: what was printed, .NET's trace, a diagnostic at the line.
  const boom = await run("boom", 'printfn "before"\ninvalidOp "boom"\n');
  expect(boom.status).toBe("error");
  expect(boom.streamed).toContain("before");
  expect(boom.streamed).toContain("Unhandled exception. System.InvalidOperationException: boom");
  expect(boom.streamed).toContain("in Program.fs:line 2");
  expect(boom.result).toContain("application/vnd.playground.diagnostics+json");

  // Async workflows on the page's one thread, and waits that a browser's thread may not make.
  const waits = await run(
    "waits",
    [
      "let after (n: int) value =",
      "    async {",
      "        do! Async.Sleep n",
      "        return value }",
      "let both = [ after 30 1; after 10 41 ] |> Async.Parallel |> Async.RunSynchronously",
      'printfn "%d" (Array.sum both)',
    ].join("\n"),
  );
  expect(waits.streamed).toContain("42");

  // Endless recursion ends the runtime of the run; the next has its own.
  const deep = await run("deep", 'let rec f n = f (n + 1) + 1\nprintfn "%d" (f 0)\n');
  expect(deep.status).toBe("error");
  expect(deep.streamed).toContain("Stack overflow.");
  expect((await run("after", 'printfn "%d" (6 * 7)\n')).streamed).toContain("42");

  await expectLongPrint(
    page,
    "fsharp",
    "playground:///fsharp/long.fs",
    `printf "%s" (String.replicate ${LONG} "x")\n`,
  );

  // What the compiler made, which runs nothing.
  expect((await run("il", "System.Console.WriteLine 1\n", "il")).result).toContain(
    "System.Console::WriteLine(int32)",
  );
  expect((await run("types", "let twice f x = f (f x)\n", "types")).result).toContain(
    "val twice: f: ('a -> 'a) -> x: 'a -> 'a",
  );

  // Hover: a member's signature and .NET's documentation.
  const hover = () => page.evaluate((uri) => window.harness.hover("fsharp", uri, 1, 16), URI);
  await expect
    .poll(async () => JSON.stringify(await hover()), { timeout: 60_000 })
    .toContain("Builds a new collection");

  // Completion: the members of a module.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("let n = List.leng");
  // The popup's text, not the label's visibility: in the Nix sandbox WebKit gives a
  // text-only span an empty box.
  await expect(page.locator(".cm-tooltip-autocomplete")).toContainText("length", {
    timeout: 60_000,
  });
  await page.keyboard.press("Escape");
  // Typed: WebKit loses a line of several inserted at once right after the popup.
  await page.keyboard.type('\nlet one: int = "one"\n');

  // A type error: the compiler's own message, under the text.
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 60_000 });

  expect(violations, violations.join("\n")).toEqual([]);
});
