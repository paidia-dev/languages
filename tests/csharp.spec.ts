import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

const URI = "playground:///csharp/Program.cs";
const PROGRAM = [
  'string[] words = ["C#", "in", "the", "page"];',
  "Console.WriteLine(string.Join(' ', words.Select(w => w.ToUpper())));",
  "",
].join("\n");

test.skip(
  !hasPackage("csharp"),
  "the C# package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("C# runs programs, each in a runtime of its own, and answers the editor", async ({ page }) => {
  test.setTimeout(420_000);
  await openHarness(page);
  await page.evaluate(() => window.harness.load("csharp"));
  await page.evaluate(({ uri, text }) => window.harness.editor("csharp", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-csharp");
  await expect(editor.locator(".pg-t-string, .pg-t-keyword").first()).toBeAttached();

  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /C# IN THE PAGE/, { timeout: 120_000 });
  const ran = JSON.parse((await editor.getAttribute("data-ran")) ?? "{}") as { status: string };
  expect(ran.status).toBe("ok");

  const run = (name: string, text: string) =>
    page.evaluate(
      async ({ uri, text }) => {
        window.harness.open("csharp", uri, text);
        const { streamed, result } = await window.harness.run("csharp", uri);
        return {
          status: result.status,
          streamed: JSON.stringify(streamed),
        };
      },
      { uri: `playground:///csharp/${name}.cs`, text },
    );

  // Tasks and timers on the page's one thread, and waits that a browser's thread may not make.
  const waits = await run(
    "waits",
    [
      "var one = Task.Run(async () => { await Task.Delay(30); return 1; });",
      "Thread.Sleep(10);",
      "Console.WriteLine(one.Result + await Task.Run(() => 41));",
    ].join("\n"),
  );
  expect(waits.streamed).toContain("42");

  // Endless recursion ends the runtime of the run; the next has its own.
  const deep = await run("deep", "int F(int n) => F(n + 1) + 1;\nConsole.WriteLine(F(0));\n");
  expect(deep.status).toBe("error");
  expect(deep.streamed).toContain("Stack overflow.");
  expect((await run("after", "Console.WriteLine(6 * 7);\n")).streamed).toContain("42");

  // A type error: Roslyn's own message, under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText('int one = "one";\n');
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 60_000 });
});

test("Stop ends a C# program without end, and the page's other playground runs on", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await openHarness(page);
  await page.evaluate(async () => {
    const code = 'Console.WriteLine("begun");\nwhile (true) { }\n';
    await window.harness.playground("csharp", "endless", { code });
    await window.harness.playground("csharp", "beside", { code: "Console.WriteLine(6 * 7);\n" });
  });
  const endless = page.locator("#endless");
  const beside = page.locator("#beside");
  await endless.locator(".pg-run").click();
  const begun = endless.locator(".pg-output").getByText("begun");
  await expect(begun).toBeVisible({ timeout: 120_000 });
  await endless.locator(".pg-stop").click();
  await expect(endless.locator(".pg-stop")).toBeHidden({ timeout: 10_000 });
  await beside.locator(".pg-run").click();
  const ran = beside.locator(".pg-output").getByText("42");
  await expect(ran).toBeVisible({ timeout: 60_000 });
});
