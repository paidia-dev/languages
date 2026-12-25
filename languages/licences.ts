/**
 * The licence of a library that a site adds (docs/plan.md L61), when the package is built: its
 * name, as the library's package gives it or as its text shows, and its text, which goes into the
 * package beside the library's files. Nothing is refused here: whether a site may ship a library is
 * for its owner to decide, and this is what they decide by.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export interface Licence {
  /** As its package names it, or an SPDX expression for a text that is known; none if neither. */
  name?: string;
  text?: string;
}

/** The files at the root of a source that hold a licence, and those that only go with one. */
const LICENCE = /^(?:un)?licen[cs]e|^copying|[-_.]licen[cs]e(?:\.\w+)?$/i;
const NOTICE = /^(?:notice|copyright)/i;

/**
 * What only the text of one licence says, in small letters and without the characters of comments,
 * in the order in which they are looked for.
 */
const TEXTS: [name: string, ...sentences: RegExp[]][] = [
  ["Unlicense", /this is free and unencumbered software released into the public domain/],
  ["Apache-2.0", /apache license version 2\.0, january 2004/],
  ["MPL-2.0", /mozilla public license,? version 2\.0/],
  ["BSL-1.0", /boost software license version 1\.0/],
  [
    "BSD-4-Clause",
    /redistribution and use in source and binary forms/,
    /all advertising materials mentioning/,
  ],
  [
    "BSD-3-Clause",
    /redistribution and use in source and binary forms/,
    /neither the names? of|names? of (?:its|the) (?:contributors|authors?).* may not be used to endorse/,
  ],
  ["BSD-2-Clause", /redistribution and use in source and binary forms/],
  ["X11", /permission is hereby granted, free of charge/, /except as contained in this notice/],
  [
    "MIT",
    /permission is hereby granted, free of charge, to any person obtaining a copy/,
    /this permission notice shall be included/,
  ],
  [
    "ISC",
    /permission to use, copy, modify,? and(?: or)? distribute this software/,
    /provided that the above copyright notice/,
  ],
  ["0BSD", /permission to use, copy, modify,? and(?: or)? distribute this software/],
];

/**
 * The licence a text is, if it is one of the usual short ones. The GPL's do not say whether a later
 * version may be taken, so they have no name here.
 */
export function recognised(text: string): string | undefined {
  const plain = text.toLowerCase().replace(/[\s*#/;%-]+/g, " ");
  return TEXTS.find(([, ...sentences]) => sentences.every((s) => s.test(plain)))?.[0];
}

/** Several licences that all hold. */
const all = (names: readonly string[]) => {
  const each = [...new Set(names)];
  return each.map((n) => (each.length > 1 && / OR /.test(n) ? `(${n})` : n)).join(" AND ");
};

/**
 * A package's own word for its licence. Where it is a list, as in nixpkgs, RubyGems, Hex and Maven, it
 * does not say whether all hold or one can be chosen, and this says so.
 */
export function word(names: string | readonly string[] = []): Licence {
  const each = [...new Set([names].flat())];
  if (each.length === 0) return {};
  const unclear = " (its package does not say whether all hold or one can be chosen)";
  return { name: each.join(", ") + (each.length > 1 ? unclear : "") };
}

/** The licence of what is in `directory`, for which its package has `names`: one, or a list of them. */
export function licenceIn(directory: string, names?: string | readonly string[]): Licence {
  const files = readdirSync(directory)
    .filter((file) => LICENCE.test(file) || NOTICE.test(file))
    .filter((file) => statSync(join(directory, file)).isFile())
    .sort()
    .map((file) => ({ file, text: readFileSync(join(directory, file), "utf8").trim() }));
  const texts = files.filter(({ file }) => LICENCE.test(file)).map((f) => recognised(f.text));
  const found = texts.length > 0 && texts.every((n) => n !== undefined) ? all(texts) : undefined;
  const known = word(names).name ?? found;
  return {
    ...(known === undefined ? {} : { name: known }),
    ...(files.length > 0 ? { text: `${files.map((f) => f.text).join("\n\n")}\n` } : {}),
  };
}

/** One licence of several things that are in the same files, `of` being what each is called. */
export function together(parts: readonly { of: string; licence: Licence }[]): Licence {
  const [first] = parts;
  if (first === undefined) return {};
  if (parts.length === 1) return first.licence;
  const names = parts.map(({ licence }) => licence.name);
  const texts = parts.map(
    ({ of, licence }) =>
      `${of}: ${licence.name ?? "no name of a licence"}\n\n${licence.text ?? "It has no text of its licence.\n"}`,
  );
  return {
    ...(names.every((n) => n !== undefined) ? { name: all(names) } : {}),
    text: texts.join(`\n${"-".repeat(72)}\n\n`),
  };
}
