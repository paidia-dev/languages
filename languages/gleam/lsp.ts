/**
 * The language worker of the Gleam package: Gleam's compiler, built to
 * WebAssembly (compiler/), type-checks the program against the standard
 * library for the editor. Diagnostics are the compiler's own, with its spans
 * (errors and warnings); hover shows the type of what is under the pointer,
 * with the documentation of a library function; completion offers a module's
 * members after `module.`, module names after `import`, and otherwise the
 * keywords, the program's own names and its imports.
 *
 * The compiler is no language server: nothing here follows a definition or
 * renames. Its own `language-server` crate needs a file system and threads.
 *
 * The file is wasm-bindgen's glue followed by this code (build.ts), one
 * classic script. Programs run in the other worker (run.ts), so a program that
 * never ends costs a restart of that one and not of the editor's diagnostics.
 */
import { serve } from "@code-playgrounds/worker";
import { createCompiler } from "./compiler.ts";

(
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground.starting(
  createCompiler().then((compiler) =>
    serve({
      name: "gleam",
      capabilities: { completionProvider: { triggerCharacters: ["."] } },
      diagnose: ({ text }) =>
        compiler.use((c) =>
          c.analyse(text, "check").diagnostics.map((d) => ({ ...d, source: "gleam" })),
        ),
      hover: ({ text }, position) => compiler.use((c) => c.hover(text, position)),
      completion: ({ text }, position) =>
        compiler.use((c) =>
          c.completion(text, position).map((e) => ({
            label: e.label,
            kind: e.kind,
            ...(e.detail ? { detail: e.detail } : {}),
            ...(e.documentation
              ? { documentation: { kind: "markdown" as const, value: e.documentation } }
              : {}),
          })),
        ),
    }),
  ),
);
