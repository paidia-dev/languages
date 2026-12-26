/**
 * PHP's own functions, classes and constants, as hover and completion show
 * them: `library.json`, which stubs.php writes when the package is built, from
 * the declarations PHP's source has of them (`*.stub.php`).
 */
import type { DeclaredClass, Member } from "./scan.ts";

export interface LibraryMember extends Omit<Member, "line"> {
  /** From 0, of a member that the text declares. */
  line?: number;
  /** What the stub says beside the declaration: more exact types, a deprecation. */
  notes?: string[];
}

export interface LibraryClass {
  name: string;
  signature: string;
  parents: string[];
  members: LibraryMember[];
  notes?: string[];
}

export interface LibraryName {
  name: string;
  signature: string;
  notes?: string[];
}

export interface LibraryData {
  functions: LibraryName[];
  classes: LibraryClass[];
  constants: LibraryName[];
}

export type AnyClass = LibraryClass | DeclaredClass;

export class Library {
  readonly functions: Map<string, LibraryName>;
  readonly classes: Map<string, LibraryClass>;
  readonly constants: Map<string, LibraryName>;

  constructor(data: LibraryData) {
    // PHP compares the names of functions and classes without regard to case.
    this.functions = new Map(data.functions.map((f) => [f.name.toLowerCase(), f]));
    this.classes = new Map(data.classes.map((c) => [c.name.toLowerCase(), c]));
    this.constants = new Map(data.constants.map((c) => [c.name, c]));
  }

  /** The class `name`, the text's own first. */
  find(name: string, own: DeclaredClass[]): AnyClass | undefined {
    const key = name.toLowerCase();
    return own.find((c) => c.name.toLowerCase() === key) ?? this.classes.get(key);
  }

  /** The members of `name` and of all it inherits from, the nearest first, each name once. */
  members(name: string, own: DeclaredClass[]): (LibraryMember & { from: string })[] {
    const found = new Map<string, LibraryMember & { from: string }>();
    const seen = new Set<string>();
    const visit = (current: string) => {
      if (seen.has(current.toLowerCase())) return;
      seen.add(current.toLowerCase());
      const c = this.find(current, own);
      if (!c) return;
      for (const m of c.members) {
        const key = `${m.kind === "method" ? "()" : m.kind === "property" ? "$" : ""}${m.name}`;
        if (!found.has(key)) found.set(key, { ...m, from: c.name });
      }
      for (const parent of c.parents) visit(parent);
    };
    visit(name);
    return [...found.values()];
  }
}
