import { expect, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { expectLongPrint, LONG } from "./long-print.ts";
import { FULL, hasPackage } from "./sites.ts";

const SITE = FULL;
const URI = "playground:///llvm-ir/main.ll";
const PROGRAM = [
  '@format = constant [15 x i8] c"%d squared: %d\\00"',
  "declare i32 @printf(ptr, ...)",
  "",
  "define i32 @main() {",
  "entry:",
  "  %side = alloca i32",
  "  store i32 12, ptr %side",
  "  %n = load i32, ptr %side",
  "  %area = mul nsw i32 %n, %n",
  "  call i32 (ptr, ...) @printf(ptr @format, i32 %n, i32 %area)",
  "  ret i32 0",
  "}",
  "",
].join("\n");

test.skip(
  !hasPackage("llvm-ir"),
  "the LLVM IR package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("LLVM IR runs, shows its steps and what LLVM makes of it, and an error as it is typed", async ({
  page,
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
  await page.evaluate(() => window.harness.load("llvm-ir"));
  await page.evaluate(({ uri, text }) => window.harness.editor("llvm-ir", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-llvm-ir");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-keyword, .pg-t-storage").first()).toBeAttached();

  // Run: compiled, linked, and run.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /12 squared: 144/, { timeout: 120_000 });
  const ran = JSON.parse((await editor.getAttribute("data-ran")) ?? "{}") as { status: string };
  expect(ran.status).toBe("ok");

  // A text for a 32-bit machine, whose program has the C package's library.
  const narrow = await page.evaluate(async () => {
    const uri = "playground:///llvm-ir/narrow.ll";
    const text =
      'target triple = "wasm32-unknown-wasip1"\n@word = constant [6 x i8] c"hello\\00"\ndeclare i32 @puts(ptr)\ndefine i32 @main() {\n  call i32 @puts(ptr @word)\n  ret i32 0\n}\n';
    window.harness.open("llvm-ir", uri, text);
    const { streamed, result } = await window.harness.run("llvm-ir", uri, "run");
    return JSON.stringify([...streamed, ...(result.items ?? [])]);
  });
  expect(narrow).toContain("hello");

  // Undefined behaviour, which the interpreter finds and links to its line.
  const poison = await page.evaluate(async () => {
    const uri = "playground:///llvm-ir/poison.ll";
    const text =
      "define i32 @main() {\n  %n = add nsw i32 2147483647, 1\n  %less = icmp slt i32 %n, 0\n  br i1 %less, label %a, label %b\na:\n  ret i32 0\nb:\n  ret i32 1\n}\n";
    window.harness.open("llvm-ir", uri, text);
    const { streamed, result } = await window.harness.run("llvm-ir", uri, "interpreter");
    return { status: result.status, items: [...streamed, ...(result.items ?? [])] };
  });
  expect(poison.status).toBe("error");
  const undefinedAt = poison.items.find((i) => JSON.stringify(i.data).includes("poison"));
  expect(undefinedAt?.source?.start.line).toBe(3);

  await expectLongPrint(
    page,
    "llvm-ir",
    "playground:///llvm-ir/long.ll",
    `declare i32 @putchar(i32)
define i32 @main() {
  br label %loop
loop:
  %i = phi i32 [ 0, %0 ], [ %next, %loop ]
  call i32 @putchar(i32 120)
  %next = add i32 %i, 1
  %more = icmp slt i32 %next, ${LONG}
  br i1 %more, label %loop, label %done
done:
  ret i32 0
}
`,
  );

  // What LLVM makes of the text, each an output.
  for (const [output, part] of [
    ["passes", "; opt -S -passes="],
    ["optimized", "ret i32 0"],
    ["graph", "%entry"],
    ["wasm", "end_function"],
  ] as const) {
    const listing = await page.evaluate(
      async ({ uri, output }) => {
        const { result } = await window.harness.run("llvm-ir", uri, output);
        return { status: result.status, text: JSON.stringify(result.items) };
      },
      { uri: URI, output },
    );
    expect(listing.status, output).toBe("ok");
    expect(listing.text).toContain(part);
  }

  // Hover: what LLVM's reference says of `mul`.
  const hover = await page.evaluate((uri) => window.harness.hover("llvm-ir", uri, 8, 11), URI);
  expect(JSON.stringify(hover)).toContain("product of its two operands");

  // Completion, then an error under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(
    "define i32 @one() {\n  ret i32 1\n}\ndefine void @two() {\n  call i32 @on",
  );
  await expect(page.locator(".cm-tooltip-autocomplete")).toContainText("@one", {
    timeout: 60_000,
  });
  await page.keyboard.press("Escape");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 60_000 });

  expect(violations, violations.join("\n")).toEqual([]);
});
