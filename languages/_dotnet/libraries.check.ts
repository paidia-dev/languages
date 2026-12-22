/**
 * Checks a package with libraries (modules/languages/_dotnet/package.nix): a published one and one
 * of the site's own, both used by one program, in the run and in the editor.
 *
 *   node languages/_dotnet/libraries.check.ts <package-dir> <dir with uses.* and uses.expected>
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { started } from "./check.ts";

const [dir, from] = process.argv.slice(2);
if (!dir || !from) throw new Error("usage: libraries.check.ts <package-dir> <program-dir>");
const { language } = JSON.parse(readFileSync(join(dir, "config.json"), "utf8")) as {
  language: "csharp" | "fsharp";
};
const { at, check, end, open, pkg, run } = await started(dir);

const text = readFileSync(join(from, language === "csharp" ? "uses.cs" : "uses.fs"), "utf8");
const asked = {
  csharp: {
    ownHover: ["using Shop;\nConsole.Write(new Basket().To|tal);", /price of all lines together/],
    hover: ["Newtonsoft.Json.JsonConvert.Serialize|Object(1);", /JSON string/],
    complete: ["new Shop.Basket().|", "Add"],
  },
  fsharp: {
    ownHover: ["Shop.Basket.to|tal []", /price of all lines together/],
    hover: ["open FParsec\nlet two = many1|Satisfy isLetter", /many1Satisfy/],
    complete: ["Shop.Basket.|", "total"],
  },
} as const;

await check("a program uses both", async () => {
  const got = await run(text);
  assert.equal(got.status, "ok", got.err + JSON.stringify(got.diagnostics));
  assert.equal(got.out, readFileSync(join(from, "uses.expected"), "utf8"));
});
await check("the editor knows both", async () => {
  assert.deepEqual(await pkg.diagnostics(open(text)), []);
  const { ownHover, hover, complete } = asked[language];
  assert.match(JSON.stringify(await at("hover", ownHover[0])), ownHover[1]);
  assert.match(JSON.stringify(await at("hover", hover[0])), hover[1]);
  const found = await at<{ label: string }[]>("completion", complete[0]);
  assert.ok(found.some(({ label }) => label === complete[1]));
});
end();
