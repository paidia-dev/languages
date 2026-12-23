/** The classes and ids of a page and of its styles, for the editor to offer. */

const QUOTED = String.raw`\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))`;
const CLASS = new RegExp(String.raw`\sclass${QUOTED}`, "gi");
const ID = new RegExp(String.raw`\sid${QUOTED}`, "gi");

const valuesOf = (html: string, pattern: RegExp): string[] =>
  [...html.matchAll(pattern)].map(([, a, b, c]) => a ?? b ?? c ?? "");

/** The ids of a page. */
export const idsIn = (html: string): string[] => [
  ...new Set(valuesOf(html, ID).filter((id) => id !== "")),
];

const named = /^-?[a-z_][\w-]*$/i;

/** A page's classes and ids, as selectors. */
export function selectorsIn(html: string): string[] {
  const classes = valuesOf(html, CLASS).flatMap((value) => value.split(/\s+/));
  return [
    ...new Set([
      ...classes.filter((name) => named.test(name)).map((name) => `.${name}`),
      ...idsIn(html)
        .filter((name) => named.test(name))
        .map((name) => `#${name}`),
    ]),
  ];
}

/** The classes that a stylesheet has rules for. */
export function classesIn(css: string): string[] {
  const selectors = css
    .replace(/\/\*.*?\*\//gs, " ")
    // What stands in a rule or after a colon is no selector, but `.5em`'s digit rules it out too.
    .matchAll(/\.(-?[a-z_][\w-]*)(?=[^{}();]*\{)/gi);
  return [...new Set([...selectors].map(([, name = ""]) => name))];
}
