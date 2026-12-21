/** The built Gforth from a directory, for the scripts that run under Node.js. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Gforth } from "./engine.ts";

export const readGforth = (directory: string): Gforth => ({
  module: new WebAssembly.Module(readFileSync(join(directory, "gforth.wasm"))),
  image: readFileSync(join(directory, "gforth.fi")),
});
