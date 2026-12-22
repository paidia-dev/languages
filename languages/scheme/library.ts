/**
 * A library of the site's as the Scheme package holds it, `libraries/<name>.json`: its files, which
 * Chibi loads at an `import`, and the names they export, which the editor tells. Written by
 * ./libraries.ts when the package is built.
 */
import type { Standard } from "./standard.ts";

export interface SchemeLibrary {
  /** The text of each file by the path where Chibi looks for it, `greeting/polite.sld`. */
  files: Record<string, string>;
  /** What a program gets, with `(greeting polite)` for the library it imports. */
  names: Standard[];
}
