/**
 * A Lua library as the package holds it, `libraries/<name>.json`: its files, which `require`
 * loads in a run, and what each module is, which the editor tells. Written by ./libraries.ts when
 * the package is built, from the modules as this Lua loads them.
 */

/** A value that a module has, or the module itself. */
export interface Value {
  /** `function`, or another type of Lua's. */
  type: string;
  /** `(root, options)` of a function. */
  parameters?: string;
  /** The comment above the function. */
  summary?: string;
  /** Where the function is: `inspect.lua:12`. */
  place?: string;
}

export interface Module extends Value {
  members: Record<string, Value>;
}

export interface LuaLibrary {
  /** The text of each file by the path that `require` finds, `mine/a.lua`. */
  files: Record<string, string>;
  modules: Record<string, Module>;
}
