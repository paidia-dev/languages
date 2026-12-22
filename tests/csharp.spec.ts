import { expect, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { expectLongPrint, LONG } from "./long-print.ts";
import { FULL, hasPackage } from "./sites.ts";

const SITE = FULL;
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

  const run = (name: string, text: string, output = "run") =>
    page.evaluate(
      async ({ uri, text, output }) => {
        window.harness.open("csharp", uri, text);
        const { streamed, result } = await window.harness.run("csharp", uri, output);
        return {
          status: result.status,
          streamed: JSON.stringify(streamed),
          result: JSON.stringify(result),
        };
      },
      { uri: `playground:///csharp/${name}.cs`, text, output },
    );

  // An exception that nothing catches: what was printed, .NET's trace, a diagnostic at the line.
  const boom = await run(
    "boom",
    'Console.WriteLine("before");\nthrow new InvalidOperationException("boom");\n',
  );
  expect(boom.status).toBe("error");
  expect(boom.streamed).toContain("before");
  expect(boom.streamed).toContain("Unhandled exception. System.InvalidOperationException: boom");
  expect(boom.streamed).toContain("in Program.cs:line 2");
  expect(boom.result).toContain("application/vnd.playground.diagnostics+json");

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

  await expectLongPrint(
    page,
    "csharp",
    "playground:///csharp/long.cs",
    `Console.Write(new string('x', ${LONG}));\n`,
  );

  // What the compiler made, which runs nothing.
  expect((await run("il", "Console.WriteLine(1);\n", "il")).result).toContain(
    "System.Console::WriteLine(int32)",
  );

  // Hover: a member's signature and .NET's documentation.
  const hover = () => page.evaluate((uri) => window.harness.hover("csharp", uri, 1, 11), URI);
  await expect
    .poll(async () => JSON.stringify(await hover()), { timeout: 60_000 })
    .toContain("standard output stream");

  // Completion: the members of an array.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("words.Leng");
  // The popup's text, not the label's visibility: in the Nix sandbox WebKit gives a
  // text-only span an empty box.
  await expect(page.locator(".cm-tooltip-autocomplete")).toContainText("Length", {
    timeout: 60_000,
  });
  await page.keyboard.press("Escape");
  // Typed: WebKit loses a line of several inserted at once right after the popup.
  await page.keyboard.type('\nint one = "one";\n');

  // A type error: Roslyn's own message, under the text.
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 60_000 });

  expect(violations, violations.join("\n")).toEqual([]);
});

test("Stop ends a C# program without end, and the page's other playground runs on", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await openPage(page, `${SITE}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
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
