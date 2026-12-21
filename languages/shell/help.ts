/**
 * Writes `help.json`, what the editor says about each command: its own `--help`, asked of the
 * shell the package runs, or for a builtin without one the usage line it prints. Run by
 * modules/languages/shell.nix with Node.js:
 *
 *   node languages/shell/help.ts <shell_engine.js> <shell_engine_bg.wasm> <out>
 */
import { readFileSync, writeFileSync } from "node:fs";

/** By command, its help; empty for one that has none. */
export type Help = Record<string, string>;

const [glue, wasm, out] = process.argv.slice(2);
if (glue && wasm && out) {
  const script = `${readFileSync(glue, "utf8")}\nreturn wasm_bindgen;`;
  const shellGlue = new Function("queueMicrotask", "setTimeout", script);
  Object.assign(globalThis, { shellGlue });
  const { commands, run } = await import("./engine.ts");
  const module = await WebAssembly.compile(readFileSync(wasm));
  const help: Help = {};
  for (const name of await commands(module)) {
    let said = "";
    const outcome = await run(
      module,
      { text: `${name} --help 2>&1`, name: "help", args: [], stdin: "", files: [] },
      (_, text) => {
        said += text;
      },
    );
    const usage = /: usage: (.*)$/m.exec(said)?.[1];
    const whole = "status" in outcome && outcome.status === 0 && /^usage/im.test(said);
    // The two options every tool has say nothing.
    const text = said.replace(/^\s*(?:-h, )?--(?:help|version)\b.*\n/gm, "").trim();
    help[name] = whole ? text.replace(/^Usage:\s*/, "") : (usage ?? "");
  }
  writeFileSync(out, `${JSON.stringify(help)}\n`);
  const missing = Object.keys(help).filter((name) => !help[name]);
  console.log(`${Object.keys(help).length} commands, no help for ${missing.join(" ")}`);
}
