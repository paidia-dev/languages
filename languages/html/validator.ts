/**
 * html-validate with this package's rules (says.ts): what an element may hold and needs. It is given
 * no configuration but these and reads no file.
 *
 * It stops at a tag that is not whole, and so has nothing to say on a page in which a tag is being
 * typed. `validate` then judges the text without that tag: what it says stays as it was before the
 * reader began to type.
 */
import { HtmlValidate, type Message, StaticConfigLoader } from "html-validate";
import { RULES } from "./says.ts";

const validator = new HtmlValidate(
  new StaticConfigLoader([], {
    root: true,
    elements: ["html5"],
    rules: Object.fromEntries(
      Object.entries(RULES).map(([name, { options }]) => [
        name,
        options ? ["error", options] : "error",
      ]),
    ),
  }),
);

/** What it reports on a text, and where it stopped; nothing where it fails itself. */
function judge(text: string): { found: Message[]; stop?: Message | undefined } {
  try {
    const all = validator.validateStringSync(text).results.flatMap(({ messages }) => messages);
    return {
      found: all.filter(({ ruleId }) => ruleId !== "parser-error"),
      stop: all.find(({ ruleId }) => ruleId === "parser-error"),
    };
  } catch {
    // It throws on a comment that turns a rule off and stands before a stray end tag.
    return { found: [] };
  }
}

/** A part of a text. */
export interface Range {
  from: number;
  to: number;
}
/** A part of a text that is left out, and what stands in its last place then. */
interface Mend extends Range {
  last?: string;
}

const blank = (text: string): string => text.replace(/[^\n]/g, " ");
/** The text with every place where it was. */
const without = (text: string, { from, to, last = "" }: Mend): string =>
  text.slice(0, from) + blank(text.slice(from, to - last.length)) + last + text.slice(to);

const count = (text: string, tag: string): number =>
  text.match(new RegExp(`<${tag}(?=[\\s/>])`, "gi"))?.length ?? 0;

/** What to leave out so that the tool comes past the place where it stopped. */
function mendOf(text: string, { message, offset }: Message): Mend | undefined {
  const rest = text.slice(offset, offset + 4);
  // The tag goes on to the end of the text.
  if (/before TAG_CLOSE/.test(message)) return { from: offset, to: text.length };
  // A `<` or `</` that begins no tag.
  if (/state TEXT/.test(message))
    return rest === "<!--" ? undefined : { from: offset, to: offset + (rest[1] === "/" ? 2 : 1) };
  if (!/expected attribute/.test(message)) return undefined;
  // A quotation mark or an = that is alone.
  if (rest[0] !== "<") return { from: offset, to: offset + 1 };
  // The next tag begins before this one ends.
  const from = text.lastIndexOf("<", offset - 1);
  const [, closing, name = ""] = /^<(\/?)([\w:-]+)/.exec(text.slice(from, offset)) ?? [];
  const others = text.slice(0, from) + text.slice(offset);
  if (!closing && count(others, `/${name}`) <= count(others, name)) return { from, to: offset };
  // Its other half is there: the tag counts, if there is room for its >.
  return /\s/.test(text[offset - 1] ?? "")
    ? { from: offset - 1, to: offset, last: ">" }
    : undefined;
}

/** How many places are mended at most: a tag that is being typed has three at worst. */
const MENDS = 5;

/**
 * What it reports on a text, and the text that it judged: `text` itself where no tag of it had to be
 * left out, or where it stops all the same and reports nothing. `aside` are the parts to leave out from
 * the start.
 */
export function validate(
  text: string,
  aside: readonly Range[],
): { found: Message[]; judged: string } {
  const left: Range[] = [];
  let mended = text;
  const leave = (mend: Mend) => {
    // All of the tag, also where one character is left out.
    left.push({ from: mended.lastIndexOf("<", mend.from), to: mend.to });
    mended = without(mended, mend);
  };
  for (const range of aside) leave(range);
  for (let mends = 0; ; mends++) {
    const { found, stop } = judge(mended);
    const mend = stop && mends < MENDS ? mendOf(mended, stop) : undefined;
    if (mend) leave(mend);
    else if (stop) return { found: [], judged: text };
    else {
      const apart = ({ offset }: Message) =>
        !left.some(({ from, to }) => from <= offset && offset < to);
      return { found: found.filter(apart), judged: mended };
    }
  }
}
