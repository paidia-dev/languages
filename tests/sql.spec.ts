import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

const URI = "playground:///sql/main.sql";
const PROGRAM = [
  "CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL);",
  "INSERT INTO users (name) VALUES ('Ada'), ('Grace'), ('Edsger');",
  "SELECT id, name FROM users WHERE id > 1 ORDER BY name;",
  "",
].join("\n");

test.skip(!hasPackage("sql"), "the SQL package is not in the e2e directory (PLAYGROUND_PACKAGES)");

test("SQL runs a script, keeps its values exact, and shows an error", async ({ page }) => {
  test.setTimeout(120_000);
  await openHarness(page);
  await page.evaluate(() => window.harness.load("sql"));

  await page.evaluate(({ uri, text }) => window.harness.editor("sql", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-sql");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-keyword, .pg-t-storage").first()).toBeAttached();

  // Run: the insert's count, then the query as a table and its row count.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /3 rows changed/, { timeout: 60_000 });
  const ran = JSON.parse((await editor.getAttribute("data-ran")) ?? "{}") as {
    status: string;
    streamed: { kind: string; data: unknown; source?: unknown }[];
  };
  expect(ran.status).toBe("ok");
  const table = ran.streamed.find((i) => i.kind === "application/vnd.playground.table+json");
  expect(table?.data).toEqual({
    columns: ["id", "name"],
    rows: [
      [3, "Edsger"],
      [2, "Grace"],
    ],
    null: "NULL",
  });
  expect(table?.source).toBeTruthy();

  // A 64-bit integer stays exact beyond 2^53.
  const big = await page.evaluate(async () => {
    const uri = "playground:///sql/big.sql";
    window.harness.open("sql", uri, "SELECT 9223372036854775807 AS big;\n");
    const { streamed } = await window.harness.run("sql", uri);
    return streamed.find((i) => i.kind === "application/vnd.playground.table+json")?.data;
  });
  expect(big).toEqual({ columns: ["big"], rows: [["9223372036854775807"]], null: "NULL" });

  // SQL's NULL is told from an empty text, and from the text of the same letters.
  const nulls = await page.evaluate(async () => {
    const uri = "playground:///sql/null.sql";
    window.harness.open("sql", uri, "SELECT NULL AS a, '' AS b, 'NULL' AS c;\n");
    const { streamed } = await window.harness.run("sql", uri);
    return streamed.find((i) => i.kind === "application/vnd.playground.table+json")?.data;
  });
  expect(nulls).toEqual({ columns: ["a", "b", "c"], rows: [[null, "", "NULL"]], null: "NULL" });

  // A syntax error: SQLite's own message, underlined in the editor.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("SELECT name FORM users;\n");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 30_000 });
});
