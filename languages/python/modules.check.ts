/**
 * Checks which modules a Python run leaves loaded for the next (`runner.py`, `_take`): those
 * on the interpreter's own search path stay (the standard library, the installed packages), a
 * module of the program's own is forgotten; and what a program is told of a module or a network that is
 * not there. Run by the `python-modules` check, under Node.js in the world the sandbox frame gives a
 * worker:
 *
 *   node languages/python/modules.check.ts <package-dir>
 */
import { startPackage } from "@paidia/core/conformance";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: modules.check.ts <package-dir>");

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });

/** Runs `text`, and gives what it prints. */
async function run(text: string) {
  const uri = pkg.open(text, { uri: "playground:///check/modules.py" });
  const result = await pkg.produce(
    { output: "run", textDocument: { uri }, trigger: "run" },
    { timeoutMs: 60_000 },
  );
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  return result.items
    .filter((i) => i.kind === "text/x-ansi")
    .map((i) => (i.data as { text: string }).text)
    .join("");
}

let failed = 0;
async function expect(name: string, runs: string[], want: string) {
  let printed = "";
  for (const text of runs) printed = await run(text);
  if (printed === want) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}: ${JSON.stringify(printed)}, wanted ${JSON.stringify(want)}`);
  }
}

await expect(
  "a standard library module the last run imported stays loaded",
  ["import colorsys\n", 'import sys\nprint("colorsys" in sys.modules)\n'],
  "True\n",
);
await expect(
  "a module of the program's own is forgotten",
  [
    'with open("mine.py", "w") as f:\n    f.write("x = 1\\n")\nimport mine\n',
    'import sys\nprint("mine" in sys.modules)\n',
  ],
  "False\n",
);
// The last line after the traceback, where the program asks for what no playground has.
for (const [text, said] of [
  ["import requests\n", "This playground has Python's standard library, and no other."],
  ["import tkinter\n", "Python has no tkinter in a browser."],
  [
    'import urllib.request\nurllib.request.urlopen("https://example.org")\n',
    "A program here has no network.",
  ],
] as const) {
  const last = (await run(text)).trimEnd().split("\n").at(-1);
  if (last !== said) failed++;
  console.log(`${last === said ? "ok  " : "FAIL"} ${JSON.stringify(text)} is told: ${last}`);
}

await pkg.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
