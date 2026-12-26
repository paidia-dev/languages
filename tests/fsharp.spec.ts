import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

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
  await openHarness(page);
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

  const run = (name: string, text: string) =>
    page.evaluate(
      async ({ uri, text }) => {
        window.harness.open("fsharp", uri, text);
        const { streamed, result } = await window.harness.run("fsharp", uri);
        return {
          status: result.status,
          streamed: JSON.stringify(streamed),
        };
      },
      { uri: `playground:///fsharp/${name}.fs`, text },
    );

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

  // A type error: the compiler's own message, under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText('let one: int = "one"\n');
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 60_000 });
});
