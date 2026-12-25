/**
 * Runs each program in a worker of its own (./program.ts), which ends with the run. So one that
 * never ends is stopped with its worker, and the next run finds ECL as it always starts. The
 * worker of the next run is started when a run has ended.
 */
import type { ProduceContext } from "@paidia/worker";
import { nested } from "../nested.ts";
import type { Files } from "./ecl.ts";
import { fetchLibraries } from "./libraries.ts";
import type { End, Order, Said } from "./program.ts";

export type Execute = (
  call: string,
  request: string,
  shown: Pick<ProduceContext, "emit" | "print">,
  signal: AbortSignal,
  /** The next line of the input, for a program that was given no text. */
  input?: () => Promise<string | null>,
) => Promise<End>;

export async function loadExecute(): Promise<Execute> {
  const bytes = async (file: string) => (await fetch(file)).arrayBuffer();
  const scripts = ["ecl.js", "program.js"].map(async (file) => (await fetch(file)).blob());
  const [module, driver, help, more, start] = await Promise.all([
    WebAssembly.compileStreaming(fetch("ecl.wasm")),
    bytes("driver.lisp"),
    bytes("help.doc"),
    fetchLibraries(),
    Promise.all(scripts).then((all) => nested(new Blob(all, { type: "text/javascript" }))),
  ]);
  const files: Files = { module, driver: new Uint8Array(driver), help: new Uint8Array(help), more };
  const ready = () => {
    const worker = start();
    worker.send({ start: files } satisfies Order);
    return worker;
  };
  let spare: ReturnType<typeof ready> | undefined = ready();

  return async (call, request, { emit, print }, signal, input = async () => null) => {
    const worker = spare ?? ready();
    spare = undefined;
    try {
      return await new Promise<End>((resolve, reject) => {
        const stop = () => reject(new Error("The run was stopped"));
        if (signal.aborted) stop();
        signal.addEventListener("abort", stop, { once: true });
        worker.listen(
          (said: Said) => {
            if ("end" in said) resolve(said.end);
            else if ("asks" in said)
              input().then((line) => worker.send({ line } satisfies Order), reject);
            else if ("printed" in said)
              for (const { stream, text } of said.printed) print(stream, text);
            else emit(said.items);
          },
          (message) =>
            resolve({
              ending: {
                crash: message || "the browser started no worker for the program",
              },
            }),
        );
        worker.send({ call, request } satisfies Order);
      });
    } finally {
      worker.end();
      spare ??= ready();
    }
  };
}
