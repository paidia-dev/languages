/** The passes a reader asks for, as `opt` takes them: its option `-passes`. */
import { passesOf } from "./text.ts";

/** A pass as the package's manifest offers it (modules/languages/llvm-ir.nix). */
export interface Pass {
  /** As a function's pipeline has it: "mem2reg", "loop-mssa(licm)"; for "cgscc" as the module's. */
  pipeline: string;
  /** What it works on. */
  on: "function" | "cgscc";
}

/** The choice that is no pass, but what the text says itself. `none` is one that is not known. */
const AS_WRITTEN = "run-line";
/** For a text that says nothing. */
const USUAL = "mem2reg";

/** One pipeline of single passes, in their order: those on functions in a row are one group. */
export function pipelineOf(passes: Pass[]): string {
  if (passes.every(({ on }) => on === "function"))
    return passes.map(({ pipeline }) => pipeline).join(",");
  const groups: string[] = [];
  let functions: string[] = [];
  const close = () => {
    if (functions.length > 0) groups.push(`function(${functions.join(",")})`);
    functions = [];
  };
  for (const { pipeline, on } of passes) {
    if (on === "function") functions.push(pipeline);
    else {
      close();
      groups.push(`${on}(${pipeline})`);
    }
  }
  close();
  return groups.join(",");
}

/** The pipelines to run, one after the other: the text's own may be any, so it stays apart. */
export function pipelines(
  text: string,
  chosen: (string | undefined)[],
  known: Record<string, Pass>,
): string[] {
  const own = chosen[0] === undefined || chosen[0] === AS_WRITTEN;
  const written = own ? passesOf(text) : undefined;
  const names = [own && !written ? USUAL : undefined, ...chosen];
  const passes = names.flatMap((name) => (name && known[name] ? [known[name]] : []));
  return [...(written ? [written] : []), ...(passes.length > 0 ? [pipelineOf(passes)] : [])];
}
