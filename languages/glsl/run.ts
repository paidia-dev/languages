/**
 * The run worker of the GLSL package:
 *
 *   run         draws the shader with the browser's WebGL: on the page's canvas for as long as the reader lets it,
 *               where the site gives programs a canvas, else its first picture as an image
 *   translated  the same shader as HLSL, as Metal's language or as SPIR-V, by glslang and SPIRV-Cross
 *
 * Both say first what glslang finds wrong, so the messages are the editor's and the same in every browser. The
 * browser's own compiler has the last word.
 */
import { serve } from "@paidia/worker";
import type { Item } from "@paidia/protocol";
import { ending } from "../ended.ts";
import { code, note } from "../show.ts";
import { browserLog, draw, SIZE } from "./draw.ts";
import { check, type Target, translate } from "./khronos.ts";
import { diagnosticsOf } from "./messages.ts";
import { type Shader, shaderOf, titleOf } from "./program.ts";
import { problemsOf } from "./problems.ts";

declare const __GLSLANG_VERSION__: string;

const NO_WEBGL =
  "This browser gives a program no WebGL here, so there is no picture. The shader itself has no mistake.\n";
const LOST =
  "The browser took the graphics card away: a picture took too long, or another program needed the card. Make the work smaller, say with fewer steps in a loop, and press Run again.\n";

/** Whose colours a translation has: HLSL and Metal look much like GLSL. */
const COLOURS: Record<Target, string> = { hlsl: "glsl", metal: "glsl", spirv: "text" };

const failed = (data: Item["data"], ...more: Item[]) => ({
  status: "error" as const,
  items: [{ kind: "application/vnd.playground.diagnostics+json", data } as Item, ...more],
});

/** The program made whole, or what is wrong with it. */
async function read(
  text: string,
): Promise<{ shader: Shader } | { wrong: ReturnType<typeof failed> }> {
  const { shader, faults } = shaderOf(text);
  const problems = problemsOf(shader, faults, await check(shader), text);
  return problems.some(({ severity }) => severity === 1) ? { wrong: failed(problems) } : { shader };
}

serve({
  name: "glsl",
  version: __GLSLANG_VERSION__,
  // Each has its own canvas and its own compiler, and a run lasts until it is stopped.
  sideBySide: ["run", "translated"],
  produce: {
    run: async (ctx) => {
      const { text, codeStart } = ctx.document;
      const program = await read(text);
      if ("wrong" in program) return program.wrong;
      const { shader } = program;
      if (typeof OffscreenCanvas === "function") {
        const log = browserLog(shader);
        if (log === undefined) return { status: "error", items: [note(NO_WEBGL.trimEnd())] };
        if (log !== "") return failed(diagnosticsOf(log, shader, text), ending(`${log.trim()}\n`));
      }
      ctx.signal.throwIfAborted();
      const alt = titleOf(text.slice(codeStart));
      const canvas = await ctx.canvas({ ...SIZE, alt, pointer: shader.pointer });
      if (!canvas) return "ok";
      const { time = 0 } = (ctx.args ?? {}) as { time?: number };
      const end = await draw(canvas, shader, time);
      if (end === "still") return "ok";
      return {
        status: "error",
        items: [ending(end === "lost" ? LOST : `${end.refused.trim()}\n`)],
      };
    },
    translated: async (ctx) => {
      const program = await read(ctx.document.text);
      if ("wrong" in program) return program.wrong;
      const target = (ctx.options["language"] ?? "hlsl") as Target;
      if (program.shader.version === "100")
        return { status: "ok", items: [note("Only a shader in GLSL ES 3.00 is translated.")] };
      const made = await translate(program.shader, target);
      if ("why" in made) return { status: "error", items: [ending(`${made.why.trim()}\n`)] };
      return { status: "ok", items: [code(COLOURS[target], made.text)] };
    },
  },
});
