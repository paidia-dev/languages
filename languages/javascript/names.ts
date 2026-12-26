/**
 * What JavaScript and TypeScript can read as a name, for a rename in the editor of either
 * (./requests.ts, ../typescript/adapter.ts). TypeScript's own rename takes any text. The rule holds for a key in
 * quotes too, so `"a-b"` can be called `ab` and not `c-d`: what is renamed with it may stand without them.
 */

/** Reserved in a module, whose code is strict. `of` and `type` are words of the language and names too. */
const RESERVED = new Set(
  (
    "await break case catch class const continue debugger default delete do else enum export extends " +
    "false finally for function if implements import in instanceof interface let new null package " +
    "private protected public return static super switch this throw true try typeof var void while " +
    "with yield"
  ).split(" "),
);
const WORD = /^[$_\p{ID_Start}](?:[$\p{ID_Continue}]|\u200c|\u200d)*$/u;

/** Whether what is called `old` can be called `name`: private as before, `#name`, or not. */
export const isName = (name: string, old: string): boolean =>
  old.startsWith("#")
    ? name.startsWith("#") && WORD.test(name.slice(1))
    : WORD.test(name) && !RESERVED.has(name);
