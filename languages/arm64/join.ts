/**
 * Writes `asim.js`, ASim as one classic script that defines `SimTool`: its three
 * source files as they are, without the 5-stage pipeline (which only draws a
 * diagram) and without CodeMirror. This package runs the simulator; ASim's
 * assembler is in the same classes and comes along unused. At load the files
 * ask a page for two things, a `load` event and an editor mode, and get two
 * empty functions; what they ask later is overridden in machine.ts. Run by
 * modules/languages/arm64.nix:
 *
 *   node languages/arm64/join.ts <asim-source> <out.js>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [source, out] = process.argv.slice(2);
if (!source || !out) throw new Error("usage: join.ts <asim-source> <out.js>");
const read = (name: string) => readFileSync(join(source, "src", name), "utf8");

const RULE = "//////////////////////////////////////////////////\n";

/** `text` without its part from the heading `from` to the heading `to`. */
function without(text: string, from: string, to: string): string {
  const start = text.indexOf(`${RULE}// ${from}\n`);
  const end = text.indexOf(`${RULE}// ${to}\n`);
  if (start < 0 || end < start) throw new Error(`asim.js has no part "${from}" before "${to}"`);
  return text.slice(0, start) + text.slice(end);
}

writeFileSync(
  out,
  [
    "// ASim, https://github.com/computation-structures/asim, MIT (asim.LICENSE.txt).",
    "var SimTool = (() => {",
    '"use strict";',
    "const window = { addEventListener() {} };",
    read("sim_tool.js"),
    "CodeMirror = { defineMode() {} };",
    read("cpu_tool.js"),
    without(read("asim.js"), "Arm Educore emulation (pipelined)", "ARMV8A syntax coloring"),
    "return SimTool;",
    "})();",
    "",
  ].join("\n"),
);
