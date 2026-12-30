/**
 * Khronos' two commands for shaders in WebAssembly (modules/languages/_glsl/tools.nix): glslang, which says what is
 * wrong with a shader and makes SPIR-V, and SPIRV-Cross, which writes that as another language. Each run has a new
 * instance, so nothing of one is left for the next.
 */
import type { Shader } from "./program.ts";

/** What is used of an Emscripten module with a file system. */
interface Program {
  FS: {
    writeFile(path: string, content: string | Uint8Array): void;
    readFile(path: string): Uint8Array<ArrayBuffer>;
    analyzePath(path: string): { exists: boolean };
  };
  callMain(argv: string[]): number;
}
interface Options {
  instantiateWasm(
    imports: WebAssembly.Imports,
    done: (instance: WebAssembly.Instance) => void,
  ): object;
  print(line: string): void;
  printErr(line: string): void;
}
type Create = (options: Options) => Promise<Program>;

/** What a command printed, and the file that it was to write, if it did. */
interface Ran {
  status: number;
  text: string;
  made?: Uint8Array<ArrayBuffer>;
}
type Command = (
  argv: string[],
  files: Record<string, string | Uint8Array>,
  made?: string,
) => Promise<Ran>;

async function load(name: string, factory: string): Promise<Command> {
  const scope = globalThis as unknown as { importScripts(path: string): void } & Record<
    string,
    Create
  >;
  // A lazy script is there for `importScripts` once it was fetched.
  const [module] = await Promise.all([
    WebAssembly.compileStreaming(fetch(`${name}.wasm`)),
    fetch(`${name}.js`),
  ]);
  scope.importScripts(`${name}.js`);
  return async (argv, files, made) => {
    const lines: string[] = [];
    const hear = (line: string) => void lines.push(line);
    const program = await (scope[factory] as Create)({
      instantiateWasm: (imports, done) => {
        done(new WebAssembly.Instance(module, imports));
        return {};
      },
      print: hear,
      printErr: hear,
    });
    for (const [path, content] of Object.entries(files)) program.FS.writeFile(path, content);
    const status = program.callMain(argv);
    return {
      status,
      text: lines.join("\n"),
      ...(made && program.FS.analyzePath(made).exists && { made: program.FS.readFile(made) }),
    };
  };
}

let glslang: Promise<Command> | undefined;
let spirvCross: Promise<Command> | undefined;

const FILE = "/shader.frag";

/** What glslang says of a shader: the text of its messages. */
export async function check({ source }: Shader): Promise<string> {
  glslang ??= load("glslang", "createGlslang");
  const run = await glslang;
  try {
    // `-C` goes on after an error, which glslang calls a risk: without it there is the first one alone.
    return (await run(["-C", "--error-column", FILE], { [FILE]: source })).text;
  } catch {
    return (await run(["--error-column", FILE], { [FILE]: source })).text;
  }
}

export type Target = "hlsl" | "metal" | "spirv";
const ARGUMENTS: Record<Exclude<Target, "spirv">, string[]> = {
  hlsl: ["--hlsl", "--shader-model", "50"],
  metal: ["--msl"],
};

/** Each number of the text in as few digits as the same 32-bit float needs: SPIRV-Cross writes 0.1 with 27. */
export const short = (text: string): string =>
  text.replace(/\b\d+\.\d{6,}\b|\b\d+\.\d{6,}(?=f)/g, (long) => {
    const value = Math.fround(Number(long));
    for (let digits = 1; digits < 9; digits++) {
      const some = Number(value.toPrecision(digits));
      if (Math.fround(some) === value && !String(some).includes("e"))
        return Number.isInteger(some) ? some.toFixed(1) : String(some);
    }
    return long;
  });

/** The shader in another language, or why there is none. */
export async function translate(
  { source }: Shader,
  target: Target,
): Promise<{ text: string } | { why: string }> {
  glslang ??= load("glslang", "createGlslang");
  // SPIR-V begins with version 3.10, which has all of 3.00. The places of the uniforms are glslang's choice.
  const argv = ["-G", "--glsl-version", "310es", "--auto-map-locations"];
  const spirv = await (await glslang)(
    [...argv, ...(target === "spirv" ? ["-H"] : []), "-o", "/shader.spv", FILE],
    { [FILE]: source },
    "/shader.spv",
  );
  if (!spirv.made) return { why: spirv.text };
  if (target === "spirv") return { text: spirv.text.slice(spirv.text.indexOf("//")) };
  // Lazy files: one that did not come is asked for again at the next try.
  spirvCross ??= load("spirv-cross", "createSpirvCross").catch((error: unknown) => {
    spirvCross = undefined;
    throw error;
  });
  const { status, text } = await (await spirvCross)(["/shader.spv", ...ARGUMENTS[target]], {
    "/shader.spv": spirv.made,
  });
  return status === 0 ? { text: short(text) } : { why: text };
}
