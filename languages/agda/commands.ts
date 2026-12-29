/**
 * What Agda reads: where a document goes in the file system and the commands
 * of its interaction loop (./engine.ts runs them). Nothing here needs the
 * WebAssembly or WASI side, so unit tests import it.
 */

export const HOME = "/home/playground";
/** Where the standard library is. */
export const STD = "/std";
/** What stands before a module's path in a file of the standard library, or of Agda's own modules. */
export const LIBRARIES = /^\/(?:std\/src|share\/[^/]+\/lib\/prim)\//;

/** Where a document goes: Agda wants a module `A.B` in `A/B.agda`. */
export function documentPath(text: string): { module: string; path: string } {
  // The first `module` at the start of a line, outside a comment's first line.
  const header = /^module\s+([^\s()]+)/m.exec(
    text.replace(/\{-[\s\S]*?-\}/g, (c) => " ".repeat(c.length)),
  );
  const name = header?.[1] ?? "Main";
  // `module _` and an unusual name stand for the file's own.
  const module = /^[\p{L}\p{N}_'.-]+$/u.test(name) && name !== "_" ? name : "Main";
  return { module, path: `${HOME}/${module.replaceAll(".", "/")}.agda` };
}

/** One command for the interaction loop; `highlighting` says whether Agda also tells what each name is. */
export function command(
  file: string,
  body: string,
  highlighting: "None" | "NonInteractive" = "None",
): string {
  return `IOTCM ${JSON.stringify(file)} ${highlighting} Direct (${body})`;
}

/** A Haskell string literal; JSON's escapes are Haskell's, apart from `\u`, which Haskell has no use for. */
export function haskellString(text: string): string {
  return JSON.stringify(text);
}

/**
 * How Agda gives a type: computed, or as it is written. A computed one may be of any size: that of
 * `p : 100 * 100 ≡ x` holds ten thousand constructors where the numbers are the text's own.
 */
export type Form = "Normalised" | "AsIs";

export const commands = {
  load: (file: string) => command(file, `Cmd_load ${haskellString(file)} []`),
  /** The same, with what each name of the text is and where it is bound (`Response.highlighting`). */
  loadNames: (file: string) =>
    command(file, `Cmd_load ${haskellString(file)} []`, "NonInteractive"),
  goalContext: (file: string, id: number, form: Form = "Normalised") =>
    command(file, `Cmd_goal_type_context ${form} ${id} noRange ""`),
  /** The type of an expression in a goal's context. */
  inferIn: (file: string, id: number, expression: string) =>
    command(file, `Cmd_infer Normalised ${id} noRange ${haskellString(expression)}`),
  /** Why a name is in scope in a goal, and where it is bound. */
  whyInScope: (file: string, id: number, name: string) =>
    command(file, `Cmd_why_in_scope ${id} noRange ${haskellString(name)}`),
  infer: (file: string, expression: string, form: Form = "Normalised") =>
    command(file, `Cmd_infer_toplevel ${form} ${haskellString(expression)}`),
  /** What a module holds that the document names, or with "" the document's own. */
  contents: (file: string, module: string) =>
    command(file, `Cmd_show_module_contents_toplevel AsIs ${haskellString(module)}`),
  compute: (file: string, expression: string) =>
    command(file, `Cmd_compute_toplevel DefaultCompute ${haskellString(expression)}`),
};
