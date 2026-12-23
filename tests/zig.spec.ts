import { expect, test } from "@playwright/test";
import { expectLongPrint, LONG } from "./long-print.ts";
import { FULL, hasPackage } from "./sites.ts";

const SITE = FULL;
const URI = "playground:///zig/main.zig";
const STD = 'const std = @import("std");\n';
const PROGRAM = `${STD}
fn square(n: u32) u32 {
    return n * n;
}

pub fn main() void {
    for (1..4) |n| std.debug.print("{d} ", .{square(@intCast(n))});
}

test "squares" {
    try std.testing.expectEqual(9, square(3));
}
`;

test.skip(!hasPackage("zig"), "the Zig package is not in the e2e directory (PLAYGROUND_PACKAGES)");

test("Zig runs a program and its tests, shows what it becomes, answers hover, and shows errors", async ({
  page,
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
  await page.goto(`${SITE}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  await page.evaluate(() => window.harness.load("zig"));

  await page.evaluate(({ uri, text }) => window.harness.editor("zig", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-zig");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-keyword, .pg-t-storage").first()).toBeAttached();

  // Run: compiled and run.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /"status":"ok".*"1 .*4 .*9 "/, {
    timeout: 120_000,
  });

  const run = (name: string, text: string) =>
    page.evaluate(
      async ({ uri, text }) => {
        window.harness.open("zig", uri, text);
        const { streamed, result } = await window.harness.run("zig", uri);
        return { status: result.status, text: JSON.stringify([streamed, result.items]) };
      },
      { uri: `playground:///zig-${name}/main.zig`, text },
    );

  // A panic: what came before it, its words, and its line where the browser tells it.
  const panic = await run(
    "panic",
    `${STD}fn at(i: usize) u8 {\n    return "abc"[i..][0];\n}\npub fn main() void {\n    std.debug.print("before", .{});\n    std.debug.print("{d}", .{at(4)});\n}\n`,
  );
  expect(panic.status).toBe("error");
  expect(panic.text).toMatch(
    /before.*panic: .*start index 4 is larger than end index 3.*in main\.at.*in main\.main/,
  );
  expect(panic.text).not.toContain("without a message");

  // An error's way, which the program keeps itself: in every browser.
  const error = await run(
    "error",
    `${STD}fn low() !void {\n    return error.Low;\n}\npub fn main() !void {\n    try low();\n}\n`,
  );
  expect(error.text).toMatch(/error: .*Low.*main\.zig:3:5: in main\.low.*"line":2.*/);

  // Recursion without end, which each engine stops at a depth of its own, and the next run.
  const deep = await run(
    "deep",
    `${STD}fn f(n: u64) u64 {\n    return f(n + 1) + 1;\n}\npub fn main() void {\n    std.debug.print("{d}", .{f(1)});\n}\n`,
  );
  expect(deep.text).toContain("The stack is full");
  const next = await run(
    "next",
    `${STD}pub fn main() void {\n    std.debug.print("42", .{});\n}\n`,
  );
  expect(next.text).toContain("42");

  await expectLongPrint(
    page,
    "zig",
    "playground:///zig-long/main.zig",
    `${STD}pub fn main(init: std.process.Init) !void {\n    const all = try init.gpa.alloc(u8, ${LONG});\n    defer init.gpa.free(all);\n    @memset(all, 'x');\n    try std.Io.File.stdout().writeStreamingAll(init.io, all);\n}\n`,
  );

  const output = (id: string) =>
    page.evaluate(async ({ uri, id }) => JSON.stringify(await window.harness.run("zig", uri, id)), {
      uri: URI,
      id,
    });
  expect(await output("check")).toMatch(/"name":"squares","ok":true/);
  expect(await output("zir")).toContain("extended(struct_decl");
  expect(await output("air")).toContain("main.square:");
  expect(await output("wasm")).toContain("(func $main.square");

  // Hover: the declaration.
  const hover = () => page.evaluate((uri) => window.harness.hover("zig", uri, 7, 46), URI);
  await expect
    .poll(async () => JSON.stringify(await hover()), { timeout: 60_000 })
    .toMatch(/fn square\(n: u32\) u32/);

  // A type error: Zig's message, under the text.
  await page.evaluate(({ uri, text }) => window.harness.editor("zig", uri, text), {
    uri: "playground:///zig-wrong/main.zig",
    text: 'pub fn main() void {\n    const n: u8 = "one";\n    _ = n;\n}\n',
  });
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 30_000 });

  expect(violations, violations.join("\n")).toEqual([]);
});
