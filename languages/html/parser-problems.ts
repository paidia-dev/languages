/**
 * What the parser meets in a text in HTML: the errors that the HTML standard names, as parse5 finds
 * them, each marked where a reader looks for it and not where the parser saw it, and the elements
 * without an end tag that the rest of the page falls into.
 */
import { elementsOf, type Parsed } from "./parse.ts";
import { PARSE_ERRORS, TREE_ERRORS } from "./says.ts";
import type { Range } from "./validator.ts";

export interface Problem extends Range {
  severity: 1 | 2 | 3 | 4;
  message: string;
  code?: string;
  /** The page that describes the code. */
  page?: string;
}

const STANDARD = "https://html.spec.whatwg.org/multipage/parsing.html#parse-error-";

/** Where the tag begins in which the text ends. */
function lastTag({ text, tags }: Parsed): number {
  const past = tags.at(-1)?.to ?? 0;
  for (const { 0: it, index } of text.slice(past).matchAll(/<!--.*?-->|<\/?[a-z]/gis))
    if (!it.startsWith("<!")) return past + index;
  return past;
}

/** What of that tag has no end: from the quotation mark that is alone, if it has one. */
function endless(parsed: Parsed): number {
  const from = lastTag(parsed);
  const quoted = /(?:=\s*)?(?:"[^"]*"?|'[^']*'?)/g;
  for (const { 0: it, index } of parsed.text.slice(from).matchAll(quoted))
    if (!/^(?:=\s*)?(["']).*\1$/s.test(it)) return from + index;
  return from;
}

/** What to mark of an error that the parser saw from `at` to `end`. */
function markOf(code: string, at: number, end: number, parsed: Parsed): [number, number] {
  const { text } = parsed;
  const from = (sign: string) => Math.max(0, text.lastIndexOf(sign, at - 1));
  const back = (what: RegExp) =>
    at - (what.exec(text.slice(Math.max(0, at - 200), at))?.[0].length ?? 0);
  /** What has no end is marked where it begins, for a line. */
  const line = (start: number): [number, number] => {
    const over = text.indexOf("\n", start);
    return [start, over < 0 ? text.length : over];
  };
  if (code === "eof-in-tag") return line(endless(parsed));
  if (code.startsWith("eof-in-")) return line(from(/comment/.test(code) ? "<!--" : "<!"));
  if (code === "incorrectly-opened-comment") return line(from("<!"));
  if (code === "nested-comment") return [from("<!--"), at];
  if (code === "end-tag-with-attributes") return [from("</"), at + 1];
  if (code === "unexpected-solidus-in-tag") return [at - 1, at];
  if (code === "duplicate-attribute") return [back(/[^\s"'<>/=]*$/), end];
  if (code === "missing-attribute-value") return [back(/[^\s"'<>/=]*\s*=\s*$/), at];
  if (code === "missing-whitespace-between-attributes")
    return [at, at + (/^[^\s"'<>/=]+/.exec(text.slice(at, at + 200))?.[0].length ?? 0)];
  if (/character-reference/.test(code)) return [from("&"), text[at] === ";" ? at + 1 : at];
  if (/tag-name$/.test(code)) return [from("<"), text[at] === ">" ? at + 1 : at];
  return [at, end];
}

/** The parser's errors. */
function errorsIn(parsed: Parsed): Problem[] {
  const { text, errors, tags } = parsed;
  const found: Problem[] = [];
  /** To where a tag goes on that has no `>` of its own. */
  let past = -1;
  const open = (from: number, next: number, code?: string) => {
    const message =
      "This tag has no > of its own: the browser takes the next tag for a part of it.";
    const to = text.slice(0, next).trimEnd().length;
    found.push({ from, to, severity: 1, message, ...(code ? { code } : {}) });
  };
  for (const { code, startOffset: at, endOffset } of errors) {
    const named = PARSE_ERRORS[code];
    const message = named ?? TREE_ERRORS[code];
    // That a page has no doctype is said apart, of a whole page alone.
    if (!message || at <= past) continue;
    const inAttribute = /^unexpected-character-in-.*attribute/.test(code);
    const next = inAttribute && text[at] === "<";
    const tag = next ? tags.find((it) => it.from < at && at < it.to) : undefined;
    const from = next ? (tag?.from ?? lastTag(parsed)) : at;
    // Of what is wrong in the tag up to here, this is the cause.
    if (inAttribute) while ((found.at(-1)?.from ?? -1) >= from) found.pop();
    if (next) {
      past = tag?.to ?? text.length;
      open(from, at, code);
      continue;
    }
    const [start, end] = markOf(code, at, endOffset, parsed);
    const page = named ? { page: STANDARD + code } : {};
    found.push({ from: start, to: end, severity: 1, message, code, ...page });
  }
  // The name of a tag takes in a < without a word.
  for (const { name, from, closing } of tags)
    if (name.includes("<")) open(from, from + (closing ? 2 : 1) + name.indexOf("<"));
  return found;
}

/**
 * The parser's errors with the elements that it closes at the end without a word: one whose content is
 * text alone, as a `<title>`, which then takes in the rest of the page, and a picture. html-validate
 * stops at both; `aside` is what it has to pass over to judge the rest.
 */
export function parserProblems(parsed: Parsed): { problems: Problem[]; aside: Range[] } {
  const { text, page, errors, tags } = parsed;
  const problems = errorsIn(parsed);
  const aside: Range[] = [];
  const unclosed = (name: string, from: number, more = "") =>
    problems.push({
      from: from + 1,
      to: from + 1 + name.length,
      severity: 1,
      message: `<${name}> is not closed: </${name}> is missing.${more}`,
    });

  for (const { tagName, sourceCodeLocation: place } of elementsOf(page)) {
    const start = place?.startTag;
    if (!/^(svg|math)$/.test(tagName) || !start || place.endTag) continue;
    if (text[start.endOffset - 2] === "/") continue;
    unclosed(tagName, start.startOffset);
    aside.push({ from: start.startOffset, to: place.endOffset });
  }

  const last = tags.at(-1);
  if (last && errors.some(({ code }) => code === "eof-in-element-that-can-contain-only-text")) {
    const { name, from, to } = last;
    const more = /<[a-z/!]/i.test(text.slice(to));
    unclosed(name, from, more ? " The rest of the page is in it." : "");
    // The tag itself may have no end, and the next one in it.
    const next = text.slice(from + 1, to).search(/<[a-z/!]/i);
    // What follows an open <script> is no markup.
    if (name !== "script") aside.push({ from, to: next < 0 ? to : from + 1 + next });
  }
  return { problems, aside };
}
