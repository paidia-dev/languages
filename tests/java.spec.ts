import { expect, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { expectVerdicts } from "./check-tests.ts";
import { expectLongPrint, LONG } from "./long-print.ts";
import { FULL, hasPackage } from "./sites.ts";

const SITE = FULL;
const URI = "playground:///java/Main.java";
const PROGRAM = [
  "enum Color { RED, GREEN }",
  "",
  "void main() {",
  '    IO.println("Hello from Java " + Arrays.toString(Color.values()));',
  "}",
  "",
].join("\n");

test.skip(
  !hasPackage("java"),
  "the Java package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("Java runs a program, lists its bytecode, and shows a type error", async ({
  page,
  browserName,
}) => {
  test.setTimeout(300_000);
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
  const download = await page.evaluate(() => window.harness.load("java"));
  expect(download).toMatchObject({ runtime: "wasm+wasm" });

  await page.evaluate(({ uri, text }) => window.harness.editor("java", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-java");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-keyword, .pg-t-storage").first()).toBeAttached();

  // Run: compiled by javac, then by TeaVM to WebAssembly, and printed.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /Hello from Java \[RED, GREEN\]/, {
    timeout: 180_000,
  });
  const ran = JSON.parse((await editor.getAttribute("data-ran")) ?? "{}") as { status: string };
  expect(ran.status).toBe("ok");

  const run = (name: string, text: string) =>
    page.evaluate(
      async ({ uri, text }) => {
        window.harness.open("java", uri, text);
        const { streamed, result } = await window.harness.run("java", uri);
        return { status: result.status, text: JSON.stringify([streamed, result.items]) };
      },
      { uri: `playground:///java/${name}.java`, text },
    );

  // An uncaught exception: status error, with what `java` prints.
  const boom = await run(
    "Boom",
    'void main() {\n    throw new IllegalStateException("boom");\n}\n',
  );
  expect(boom.status).toBe("error");
  expect(boom.text).toContain("java.lang.IllegalStateException: boom");
  // WebKit gives no places in WebAssembly.
  if (browserName !== "webkit") expect(boom.text).toContain("at Main.main(Main.java:2)");

  // A class TeaVM's library lacks: refused before the program runs, and named.
  const missing = await run(
    "Missing",
    "import java.util.concurrent.Executors;\nvoid main() {\n    Executors.newCachedThreadPool();\n}\n",
  );
  expect(missing.status).toBe("error");
  expect(missing.text).toContain("does not have java.util.concurrent.Executors");

  // The class file's instructions, each linked to its line.
  const bytecode = await page.evaluate(async (text) => {
    const uri = "playground:///java/Bytecode.java";
    window.harness.open("java", uri, text);
    return (await window.harness.run("java", uri, "bytecode")).result;
  }, PROGRAM);
  expect(bytecode.status).toBe("ok");
  expect(JSON.stringify(bytecode.items)).toContain("invokestatic");

  // A type error: javac's diagnostic under the text, as the reader types.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText('int bad = "one";\n');
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 120_000 });

  await expectLongPrint(
    page,
    "java",
    "playground:///java/Long.java",
    `void main() {\n    IO.println("x".repeat(${LONG}));\n}\n`,
  );

  await expectVerdicts(page, "java", "playground:///java/Check.java", {
    code: "int total(int... xs) {\n    return xs[0];\n}\n",
    tests: [
      "import static org.junit.jupiter.api.Assertions.*;",
      "import org.junit.jupiter.api.Test;",
      "@Test void one() { assertEquals(1, total(1)); }",
      "@Test void none() { total(); }",
      "@Test void two() { assertEquals(3, total(1, 2)); }",
      "",
    ].join("\n"),
    verdicts: [
      "ok one",
      "FAIL none: java.lang.ArrayIndexOutOfBoundsException: Index 0 out of bounds for length 0",
      "FAIL two: expected 3, got 1",
    ],
    places: ["2 java.lang.ArrayIndexOutOfBoundsException: Index 0 out of bounds for length 0"],
  });

  expect(violations, violations.join("\n")).toEqual([]);
});

test("a Java program that reads its input asks for each line while it runs", async ({ page }) => {
  test.setTimeout(300_000);
  await openPage(page, `${SITE}/java.html`);
  const playground = page.locator("#ask");
  await playground.getByRole("button", { name: /^Run(:|$)/ }).click();
  const line = playground.locator(".pg-ask input");
  await expect(line).toBeVisible({ timeout: 180_000 });
  await expect(playground.locator(".pg-ask-prompt")).toHaveText("How many? ");
  await line.fill("2");
  await line.press("Enter");
  await expect(playground.locator(".pg-ask-prompt")).toHaveText("Name? ");
  await line.fill("Ada Lovelace");
  await line.press("Enter");
  await playground.getByRole("button", { name: "End of input" }).click();
  await expect(playground.locator(".pg-output")).toContainText(
    "How many? 2\nName? Ada Lovelace\nAda Lovelace Ada Lovelace false",
  );
});
