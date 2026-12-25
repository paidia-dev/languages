import { openPage } from "@paidia/core/testing";
import { expect, test } from "@playwright/test";
import { expectLongPrint, LONG } from "./long-print.ts";
import { FULL, hasPackage } from "./sites.ts";

const SITE = FULL;
const URI = "playground:///dart/main.dart";
const PROGRAM = [
  "/// The square of a number.",
  "int square(int n) => n * n;",
  "",
  "void main() {",
  "  // The first squares.",
  "  print([for (var n = 1; n < 4; n++) square(n)]);",
  "  print(1 << 40);",
  "}",
  "",
].join("\n");

test.skip(
  !hasPackage("dart"),
  "the Dart package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("Dart runs programs apart, shows an error with its calls, and helps in the editor", async ({
  page,
  browserName,
}) => {
  test.setTimeout(240_000);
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
  await page.evaluate(() => window.harness.load("dart"));

  await page.evaluate(({ uri, text }) => window.harness.editor("dart", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-dart");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-comment").first()).toBeAttached();

  // Run: compiled to WebAssembly and run, with 64-bit integers.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute(
    "data-ran",
    /"status":"ok".*\[1, 4, 9\]\\n.*1099511627776\\n/,
    { timeout: 120_000 },
  );

  const run = (name: string, text: string) =>
    page.evaluate(
      async ({ uri, text }) => {
        window.harness.open("dart", uri, text);
        const { streamed, result } = await window.harness.run("dart", uri);
        const items = [...streamed, ...(result.items ?? [])];
        return {
          status: result.status,
          text: items
            .filter((i) => i.kind === "text/x-ansi")
            .map((i) => (i.data as { text: string }).text)
            .join(""),
        };
      },
      { uri: `playground:///dart/${name}.dart`, text },
    );

  // An error that nothing caught, also from a timer, with its calls. Safari's stacks have no lines.
  const boom = await run(
    "boom",
    "void half(int n) {\n  if (n.isOdd) throw StateError('odd');\n}\nvoid main() {\n  print('before');\n  Future(() => half(3));\n}\n",
  );
  expect(boom.status).toBe("error");
  expect(boom.text).toMatch(
    browserName === "webkit"
      ? /^before\nUnhandled exception:\nBad state: odd\n#0 {6}half \(main\.dart\)\n/
      : /^before\nUnhandled exception:\nBad state: odd\n#0 {6}half \(main\.dart:2:16\)\n#1 {6}main\.<anonymous closure> \(main\.dart:6:16\)\n/,
  );

  // Recursion as deep as this browser's stack holds.
  const deep = await run(
    "deep",
    "int f(int n) => n == 0 ? 0 : 1 + f(n - 1);\nvoid main() {\n  print(f(2000));\n  print(f(100000000));\n}\n",
  );
  expect(deep.status).toBe("error");
  expect(deep.text).toMatch(/^2000\nUnhandled exception:\nStack Overflow\n[\s\S]*less stack/);

  // Files in memory, a timer that waits, and `exit`.
  const files = await run(
    "files",
    [
      "import 'dart:async';",
      "import 'dart:io';",
      "void main() async {",
      "  File('a.txt').writeAsStringSync('kept');",
      "  Timer(const Duration(minutes: 5), () => print('never'));",
      "  await Future.delayed(const Duration(milliseconds: 5));",
      "  stdout.writeln(File('a.txt').readAsStringSync());",
      "  exit(0);",
      "}",
    ].join("\n"),
  );
  expect(files).toEqual({ status: "ok", text: "kept\n" });

  // Two programs at once, on one compiler, keep apart.
  const tick = (name: string) =>
    run(
      name,
      `void main() async {\n  for (var i = 0; i < 3; i++) {\n    await Future.delayed(const Duration(milliseconds: 5));\n    print('${name}$i');\n  }\n}\n`,
    );
  expect(await Promise.all([tick("a"), tick("b")])).toEqual([
    { status: "ok", text: "a0\na1\na2\n" },
    { status: "ok", text: "b0\nb1\nb2\n" },
  ]);

  await expectLongPrint(
    page,
    "dart",
    "playground:///dart/long.dart",
    `void main() => print('x' * ${LONG});\n`,
  );

  // Hover: the program's own documentation, and the library's.
  const hover = (line: number, character: number) =>
    page
      .evaluate(({ uri, line, character }) => window.harness.hover("dart", uri, line, character), {
        uri: URI,
        line,
        character,
      })
      .then((h) => JSON.stringify(h));
  await expect.poll(() => hover(5, 38), { timeout: 60_000 }).toContain("The square of a number.");
  expect(await hover(5, 3)).toContain("Prints an object to the console");

  // Completion, also of a library that is not imported yet.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("final later = Complet");
  await expect(page.locator(".cm-tooltip-autocomplete")).toContainText("Completer", {
    timeout: 30_000,
  });
  await page.keyboard.press("Escape");

  // A type error: the analyzer's diagnostic, under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("\nfinal int wrong = 'text';\n");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 30_000 });

  expect(violations, violations.join("\n")).toEqual([]);
});

test("Stop ends a Dart program that waits and one that is compiled, and the next runs are right", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await openPage(page, `${SITE}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  await page.evaluate(async () => {
    await window.harness.playground("dart", "loop", {
      code: "void main() async {\n  for (var i = 0; ; i++) {\n    print('turn $i');\n    await Future.delayed(const Duration(milliseconds: 10));\n  }\n}\n",
    });
    await window.harness.playground("dart", "beside", {
      code: "void main() => print('beside');\n",
    });
  });
  const loop = page.locator("#loop");
  const beside = page.locator("#beside");
  const output = loop.locator(".pg-output");
  const stop = async () => {
    await loop.locator(".pg-stop").click();
    await expect(loop.locator(".pg-stop")).toBeHidden({ timeout: 5_000 });
  };
  /** A run beside it, by the same compiler: what the stopped one still did is over then. */
  const next = async () => {
    await beside.locator(".pg-run").click();
    await expect(beside.locator(".pg-stop")).toBeVisible();
    await expect(beside.locator(".pg-stop")).toBeHidden({ timeout: 60_000 });
    await expect(beside.locator(".pg-output")).toContainText("beside");
  };

  await loop.locator(".pg-run").click();
  await expect(output).toContainText("turn 5", { timeout: 120_000 });
  await stop();
  const shown = await output.textContent();
  await next();
  expect(await output.textContent()).toBe(shown);

  // Now the compiler is there, and a run begins with a compile of a second or so. One that is stopped
  // there has printed nothing, so what the run before it printed stays, and says so.
  await loop.locator(".pg-run").click();
  await stop();
  await next();
  await expect(output).toContainText("This output is from an earlier run.");
  await loop.locator(".pg-run").click();
  await expect(output).not.toContainText("earlier run", { timeout: 60_000 });
  await expect(output).toContainText("turn 5", { timeout: 60_000 });
  await stop();
  expect((await output.textContent())?.match(/turn 0\n/g)).toHaveLength(1);
});
