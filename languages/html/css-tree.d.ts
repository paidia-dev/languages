/** The part of css-tree (3.2) that values.ts uses: the package has no types of its own. */
declare module "css-tree" {
  export interface Place {
    start: { offset: number };
    end: { offset: number };
  }
  export interface CssNode {
    type: string;
    loc?: Place | null;
    name?: string;
    children?: Iterable<CssNode>;
  }
  export interface Declaration extends CssNode {
    type: "Declaration";
    property: string;
    value: CssNode;
  }
  export interface MatchError extends Error {
    /** What of the value does not fit. */
    loc?: Place;
  }
  export function parse(
    text: string,
    options?: { context?: string; positions?: boolean; onParseError?: (error: Error) => void },
  ): CssNode;
  export function walk(
    root: CssNode,
    visit: (this: { rule: CssNode | null }, node: CssNode) => void,
  ): void;
  /** A part of a value's syntax: a word, the name of a type or a property, or a group of parts. */
  export interface Syntax {
    type: string;
    name?: string;
    terms?: Syntax[];
    term?: Syntax;
  }
  export const lexer: {
    cssWideKeywords: string[];
    matchProperty(name: string, value: CssNode | string): { error: MatchError | null };
    /** `null` for a name it does not know, no `syntax` for a kind of token such as `<length>`. */
    getProperty(name: string): { syntax?: Syntax | null } | null;
    getType(name: string): { syntax?: Syntax | null } | null;
  };
}
