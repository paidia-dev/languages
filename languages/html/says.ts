/**
 * What the two checkers of HTML report, in plain words: the errors that the HTML standard names, as
 * parse5 finds them, and the rules of html-validate. A sentence says no more than the tool found. One
 * without a sentence here keeps the tool's own.
 */

/** The standard's errors, by their names there. */
export const PARSE_ERRORS: Readonly<Record<string, string>> = {
  "abrupt-closing-of-empty-comment": "This comment ends too early: write <!-- and -->.",
  "abrupt-doctype-public-identifier": "The doctype ends too early. <!DOCTYPE html> is enough.",
  "abrupt-doctype-system-identifier": "The doctype ends too early. <!DOCTYPE html> is enough.",
  "absence-of-digits-in-numeric-character-reference": "After &# comes a number, as in &#8364;.",
  "cdata-in-html-content": "HTML has no CDATA sections: the browser makes a comment of this.",
  "character-reference-outside-unicode-range": "There is no character with this number.",
  "control-character-in-input-stream": "A control character stands here.",
  "control-character-reference": "This number is a control character.",
  "duplicate-attribute": "The element has this attribute already: the browser ignores the second.",
  "end-tag-with-attributes": "An end tag has no attributes: the browser ignores them.",
  "end-tag-with-trailing-solidus": "An end tag has no slash before its >.",
  "eof-before-tag-name": "A tag begins here and has no name. For the character itself write &lt;.",
  "eof-in-cdata": "This CDATA section does not end: ]]> is missing.",
  "eof-in-comment": "This comment does not end: --> is missing.",
  "eof-in-doctype": "The doctype does not end: > is missing.",
  "eof-in-script-html-comment-like-text": "The comment in this script does not end.",
  "eof-in-tag": "This tag does not end: a quotation mark or the > is missing.",
  "incorrectly-closed-comment": "A comment ends with -->, not with --!>.",
  "incorrectly-opened-comment": "A comment begins with <!--. The browser makes a comment of this.",
  "invalid-character-sequence-after-doctype-name":
    "The doctype has too much in it. <!DOCTYPE html> is enough.",
  "invalid-first-character-of-tag-name":
    "The name of a tag begins with a letter. For the character < itself write &lt;.",
  "missing-attribute-value": "The attribute has an = and no value.",
  "missing-doctype-name": "The doctype has no name: write <!DOCTYPE html>.",
  "missing-end-tag-name": "This end tag has no name: the browser ignores it.",
  "missing-semicolon-after-character-reference": "A ; is missing after this character's name.",
  "missing-whitespace-before-doctype-name": "A space is missing: write <!DOCTYPE html>.",
  "missing-whitespace-between-attributes": "A space is missing before this attribute.",
  "nested-comment": "A comment cannot hold another: it ends at the first -->.",
  "non-void-html-element-start-tag-with-trailing-solidus":
    "The browser ignores this slash, so the element stays open: it needs an end tag.",
  "noncharacter-character-reference": "This number is no character.",
  "noncharacter-in-input-stream": "What stands here is no character.",
  "null-character-reference": "This number is no character.",
  "surrogate-character-reference": "This number is half a character.",
  "surrogate-in-input-stream": "Half a character stands here.",
  "unexpected-character-in-attribute-name":
    "A quotation mark stands in the name of an attribute. Is another one missing before it?",
  "unexpected-character-in-unquoted-attribute-value":
    "This value has a quotation mark, an =, a < or a ` in it: put the whole value in quotation marks.",
  "unexpected-equals-sign-before-attribute-name":
    "The name of an attribute is missing before the =.",
  "unexpected-null-character": "A character with the number 0 stands here.",
  "unexpected-question-mark-instead-of-tag-name":
    "HTML has no <?…>: the browser makes a comment of this.",
  "unexpected-solidus-in-tag": "The browser ignores this slash.",
  "unknown-named-character-reference":
    "There is no character of this name. For the character & itself write &amp;.",
};

/** What parse5 reports beyond the names that the standard gives. */
export const TREE_ERRORS: Readonly<Record<string, string>> = {
  "abandoned-head-element-child": "This belongs in the <head>, and the browser puts it there.",
  "disallowed-content-in-noscript-in-head": "This may not stand in a <noscript> of the <head>.",
  "misplaced-doctype": "The doctype stands at the very beginning: the browser ignores it here.",
  "misplaced-start-tag-for-head-element": "The page has a <head> already, or is past it.",
  "nested-noscript-in-head": "A <noscript> cannot hold another.",
  "non-conforming-doctype": "An old doctype. <!DOCTYPE html> is enough.",
};

export interface Rule {
  /** `false` leaves the rule off for a part of what it reports. */
  words(message: string): string | false;
  options?: Record<string, unknown>;
}

/** The tool's own words. */
const own = (): Rule => ({ words: (message) => message });
/** Its words changed: the first pattern that fits, else as they are. */
const put = (...forms: [RegExp, string | false][]): Rule => ({
  words(message) {
    for (const [pattern, words] of forms)
      if (pattern.test(message)) return words && message.replace(pattern, words);
    return message;
  },
});

/**
 * The rules of html-validate that are on: those on what an element may hold and needs, and on what
 * keeps someone out. Off are its rules of style (quotation marks, capitals, inline styles), those
 * that a fragment breaks by being one, and those whose mistake parse5 reports.
 */
export const RULES: Readonly<Record<string, Rule>> = {
  "close-order": put(
    [/^Stray end tag '(<\/(.+)>)'$/, "$1 ends nothing: no <$2> is open here."],
    [/^Unclosed element '<(.+)>'$/, "<$1> is not closed: </$1> is missing."],
    [
      /^End tag '(<\/.+>)' seen but there were open elements$/,
      "$1 comes before the end of what is open inside: elements close in the opposite order.",
    ],
  ),
  // HTML lets a text leave out these end tags. Only a paragraph that ends early surprises.
  "no-implicit-close": put(
    [
      /^Element <p> is implicitly closed by adjacent <(.+)>$/,
      "This paragraph ends before the <$1>: a <p> cannot hold it.",
    ],
    [/./, false],
  ),
  "void-content": put([
    /^End tag for <(.+)> must be omitted$/,
    "<$1> has no end tag, as nothing can stand in it.",
  ]),
  "element-name": put([/^<(.+)> is not a valid element name$/, "HTML has no element <$1>."]),
  "element-permitted-content": put(
    [
      /^<(.+)> element is not permitted as content under <(.+)>$/,
      "<$1> may not stand here in <$2>.",
    ],
    [
      /^<(.+)> element is not permitted as a descendant of <(.+)>$/,
      "<$1> may not stand anywhere in <$2>.",
    ],
  ),
  "element-permitted-parent": own(),
  "element-permitted-occurrences": own(),
  "element-permitted-order": own(),
  "element-required-ancestor": own(),
  "element-required-attributes": put(
    [
      /^<html> is missing required "lang" attribute$/,
      '<html> needs a lang, such as lang="en": it tells a screen reader how to say the text.',
    ],
    [/^<(.+)> is missing required "(.+)" attribute$/, "<$1> needs the attribute $2."],
  ),
  "element-required-content": put(
    // The browser adds these two.
    [/must have <(head|body)>/, false],
    [/^<(.+)> element must have <(.+)> as content$/, "<$1> needs a <$2> in it."],
  ),
  "no-dup-id": put([
    /^Duplicate ID "(.+)"$/,
    'Another element has the id "$1" already: an id stands once in a page.',
  ]),
  deprecated: put([/^<(.+)> is deprecated: use CSS instead$/, "<$1> is out of date: use CSS."]),
  "no-deprecated-attr": put([
    /^Attribute "(.+)" is deprecated on <(.+)> element$/,
    "The attribute $1 of <$2> is out of date.",
  ]),
  "attribute-allowed-values": put([
    /^Attribute "(.+?)" has invalid value "(.*)"$/s,
    'The attribute $1 does not take "$2".',
  ]),
  "attribute-misuse": own(),
  "input-attributes": own(),
  "map-dup-name": own(),
  "map-id-name": own(),
  "no-multiple-main": put([
    /^Multiple <main> elements present in document$/,
    "Another <main> stands in the page: it shows one.",
  ]),
  "no-missing-references": put([
    /^Element references missing id "(.+)"$/,
    'No element of the page has the id "$1".',
  ]),
  "heading-level": {
    ...put([
      /^Heading level can only increase by one, expected <(.+)> but got <(.+)>$/,
      "A level is left out: after the heading above comes <$1>, not <$2>.",
    ]),
    options: { minInitialRank: "any", allowMultipleH1: true },
  },
  "empty-heading": put([/^<(.+)> cannot be empty, must have text content$/, "<$1> has no text."]),
  "empty-title": put([/^<title> cannot be empty, must have text content$/, "<title> has no text."]),
  "input-missing-label": put([
    /^<(.+)> element does not have a <label>$/,
    "<$1> has no <label>: put one around it, or one whose for is the id of this field.",
  ]),
  "area-alt": own(),
  "wcag/h30": put([
    /^Anchor link must have a text describing its purpose$/,
    "This link has no text that says where it leads.",
  ]),
  "wcag/h36": own(),
  "wcag/h37": put([
    /^<(.+)> is missing required "alt" attribute$/,
    '<$1> needs an alt that says what the picture shows, or alt="" for mere decoration.',
  ]),
  "wcag/h71": put([
    /^<fieldset> must have a <legend> as the first child$/,
    "<fieldset> needs a <legend> as its first element: the name of the group.",
  ]),
  "text-content": put([
    /^<(.+)> must have accessible text$/,
    "<$1> has no text that a screen reader could say.",
  ]),
  "multiple-labeled-controls": own(),
  "aria-label-misuse": own(),
  "aria-allowed-attr": own(),
  "no-abstract-role": own(),
  "aria-hidden-body": own(),
  "no-deprecated-aria-attr": own(),
};
