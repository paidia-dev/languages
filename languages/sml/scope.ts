/**
 * Whether a declaration of the top level binds a name inside it too: as a parameter, in a pattern, or in
 * a `let`, `local` or `struct`. SOSML keeps no scopes, so such a name is left without an answer, also
 * where the outer one would be meant.
 */
import type { Token } from "./lex.ts";

const OPENS = new Set(["let", "local", "struct", "sig", "abstype"]);
/** What a pattern, or a name that is bound, follows. */
const DECLARES = new Set(["val", "fun", "exception", "datatype", "type", "abstype", "structure"]);
const MATCHES = new Set(["fn", "handle", "|"]);

/** `isBound`: whether the declaration binds the name at its own level, which is not inside it. */
export function bindsInside(tokens: readonly Token[], name: string, isBound: boolean): boolean {
  /** The word that a pattern follows, and the brackets around it, until its `=` or `=>`. */
  let pattern: { after: string; brackets: number } | undefined;
  /** The brackets around a type in the pattern: `x : int`. */
  let type: number | undefined;
  let declared = "";
  let brackets = 0;
  let depth = 0;
  let cases = 0;
  const open = (after: string) => {
    pattern = { after, brackets };
    type = undefined;
  };
  for (const [i, { text, kind }] of tokens.entries()) {
    const before = tokens[i - 1]?.text ?? "";
    if (text === "(" || text === "[" || text === "{") brackets++;
    else if (text === ")" || text === "]" || text === "}") {
      brackets--;
      if (pattern && brackets < pattern.brackets) pattern = undefined;
    }
    if (type !== undefined && (brackets < type || (text === "," && brackets === type)))
      type = undefined;

    if (DECLARES.has(text)) declared = text;
    if (DECLARES.has(text) || text === "and") open(declared);
    else if (MATCHES.has(text)) open(text);
    else if (text === "case") cases++;
    else if (text === "of") {
      // That of a `datatype` or an `exception` names a type.
      if (cases > 0) open("|");
      else pattern = undefined;
      cases = Math.max(0, cases - 1);
    } else if ((text === "=" || text === "=>") && brackets === pattern?.brackets)
      pattern = undefined;
    else if (text === ":" && pattern) type = brackets;
    else if (text === "end") {
      depth--;
      pattern = undefined;
    } else if (text === "in") pattern = undefined;
    if (OPENS.has(text)) depth++;

    if (kind !== "id" || text !== name || !pattern || type !== undefined) continue;
    // A field of a record: `{ x = y }`.
    if (brackets > pattern.brackets && tokens[i + 1]?.text === "=") continue;
    // A function's name stands first in each clause; what follows it are parameters.
    const isOwn =
      pattern.after === "fun" || MATCHES.has(pattern.after)
        ? ["fun", "and", "|", "op"].includes(before)
        : true;
    if (depth > 0 || !isBound || !isOwn) return true;
  }
  return false;
}
