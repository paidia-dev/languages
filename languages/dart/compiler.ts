/**
 * Loads the compiler (./engine/compiler.dart, dart2wasm compiled by itself) and compiles programs
 * with it, one at a time: an error that ends the compiler does not say which program had it, and
 * would leave the others without an answer.
 */
import { compile as load } from "dart-compiler";
import { begin, end, reason } from "./guard.ts";
import type { Message } from "./places.ts";
import type { Program } from "./sources.ts";
import { checkBrowser, setBase } from "./world.ts";

/** What the compiler answers. Without `wasm` there is no program, and `messages` say why. */
export interface Output {
  wasm?: Uint8Array;
  js?: string;
  map?: string;
  messages: Message[];
  /** The compiler's own fault, in its words. */
  failure?: string;
}

export type Compile = (program: Program) => Promise<Output>;

type Raw = Omit<Output, "messages"> & { messages: string };

const scope = globalThis as unknown as {
  dartCompiler(platform: Uint8Array): (program: string) => Promise<Raw>;
};

export async function loadCompiler(): Promise<Compile> {
  checkBrowser();
  setBase();
  const [module, platform] = await Promise.all([
    fetch("compiler.wasm").then(async (r) => load(new Uint8Array(await r.arrayBuffer()))),
    fetch("platform.dill").then(async (r) => new Uint8Array(await r.arrayBuffer())),
  ]);
  /** Hears of the error that ends the compiler. */
  let failed = end;
  /** A compiler that has compiled nothing yet. */
  const start = async () => {
    const call = begin((error) => failed(error));
    (await module.instantiate({})).invokeMain();
    const compiler = scope.dartCompiler(platform);
    return (program: Program) =>
      new Promise<Raw>((resolve, reject) => {
        failed = reject;
        call(() => compiler(JSON.stringify(program)).then(resolve, reject));
      });
  };
  let compiler = await start();

  const compile = async (program: Program): Promise<Output> => {
    try {
      const raw = await compiler(program);
      return { ...raw, messages: JSON.parse(raw.messages) as Message[] };
    } catch (error) {
      compiler = await start();
      return { messages: [], failure: reason(error) };
    } finally {
      failed = end;
    }
  };

  let turn: Promise<unknown> = Promise.resolve();
  return (program) => {
    const output = turn.then(() => compile(program));
    turn = output;
    return output;
  };
}
