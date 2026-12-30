/**
 * Whether a language's package says what its files are under (`checks.npm`, docs/plan.md L78). A `license`
 * written by hand names what its writer knew of, so this looks at the files:
 *
 * - `LIBRARIES`: a library leaves a trace in the program that holds it. The package has its notice then,
 *   and `license` its licence.
 * - A text lists the parts of a program, each with its licence: `license` allows each.
 * - `TEXTS`: each licence that `license` names has its text in the package. Which ones it may name is in
 *   `.claude/rules/licences.md` (`checks.licence-names`).
 * - `<name>.SOURCE.txt` names each licence that asks for the source and each listed part under one.
 *
 * A trace finds a library that has a row, and no other: docs/npm.md says how to add one.
 */
import { asksForSource } from "./package.ts";
import type { Content } from "./unpack.ts";

interface Library {
  name: string;
  /** What a program holds with this library alone: one of them is enough. */
  traces: readonly (string | Buffer)[];
  /** Words of its notice, as `plain` gives them. */
  notice: RegExp;
  /** An SPDX expression that `license` has to allow. */
  licence: string;
}

const doubles = (...numbers: number[]) => Buffer.from(Float64Array.from(numbers).buffer);
const words = (...numbers: number[]) => Buffer.from(Uint32Array.from(numbers).buffer);
const hex = (digits: string) => Buffer.from(digits, "hex");

export const LIBRARIES: readonly Library[] = [
  {
    name: "Boehm's collector",
    traces: ["GC Warning: "],
    notice: /Boehm/,
    licence: "Boehm-GC",
  },
  {
    name: "Boost.JSON",
    traces: ["boost.json"],
    notice: /Boost Software License/,
    licence: "BSL-1.0",
  },
  {
    name: "Brotli",
    traces: ["timedownlifeleft"],
    notice: /Brotli/,
    licence: "MIT",
  },
  {
    name: "bzip2",
    traces: ["bzip2/libbzip2: internal error"],
    notice: /Julian R? ?Seward/,
    licence: "bzip2-1.0.6",
  },
  {
    // Its powers of ten for a small exponent.
    name: "David M. Gay's conversion of numbers",
    traces: [doubles(1e-16, 1e-32, 1e-64, 1e-128)],
    notice: /author of this software is David M\. Gay|Lucent Technologies\. Permission to use/,
    // The files of his later gdtoa have the words of the HPND.
    licence: "dtoa OR HPND",
  },
  {
    name: "Expat",
    traces: ["illegal parameter entity reference"],
    notice: /Expat maintainers/,
    licence: "MIT",
  },
  {
    name: "FFmpeg",
    traces: ["Update your FFmpeg version to the newest one from Git"],
    notice: /FFmpeg/,
    licence: "LGPL-2.1-or-later",
  },
  {
    // The names of its modules, which it looks up by them.
    name: "FreeType",
    traces: ["tt-cmaps"],
    notice: /The FreeType Project LICENSE/,
    licence: "FTL",
  },
  {
    name: "fzstd, in js_of_ocaml's runtime",
    traces: ["window size too large (>2046MB)"],
    notice: /Arjun Barrett/,
    licence: "MIT",
  },
  {
    name: "Gladman's SHA and HMAC, in SWI-Prolog",
    traces: ["HMAC-SHA only for SHA-1 and SHA-256"],
    notice: /Brian Gladman/,
    licence: "Brian-Gladman-3-Clause",
  },
  {
    name: "GMP",
    traces: ["GNU MP: Cannot allocate", "__gmpn_"],
    notice: /GMP, https:\/\/gmplib\.org|part of the GNU MP Library/,
    // The one in ECL is from before GMP's licence changed.
    licence: "LGPL-3.0-or-later OR LGPL-2.1-or-later",
  },
  {
    name: "Go's runtime",
    traces: ["runtime: goroutine "],
    notice: /The Go Authors/,
    licence: "BSD-3-Clause",
  },
  {
    name: "HACL*",
    traces: ["HACL* internal routine failed"],
    notice: /HACL\*/,
    licence: "MIT",
  },
  {
    name: "ICU",
    traces: ["U_ILLEGAL_ARGUMENT_ERROR"],
    notice: /Unicode, Inc|International Business Machines/,
    licence: "ICU OR Unicode-3.0",
  },
  {
    name: "ieee754, the npm package",
    traces: ["ieee754. BSD-3-Clause License"],
    notice: /ieee754|Fair Oaks Labs/,
    licence: "BSD-3-Clause",
  },
  {
    name: "InChI",
    traces: ["InChI version 1, Software"],
    notice: /InChI Project/,
    licence: "MIT",
  },
  {
    name: "libffi",
    traces: ["ffi_prep_closure_loc", "ffi_call_js"],
    notice: /libffi/,
    licence: "MIT",
  },
  {
    name: "liblzma",
    // The first entries of its CRC64, or a function that a module takes from it.
    traces: ["lzma_stream_decoder", hex("00000000000000006f5fa703be4c2eb3")],
    notice: /for any purpose with or without fee is hereby granted\. THE SOFTWARE/,
    // In the public domain until xz 5.6.
    licence: "0BSD OR LicenseRef-Public-Domain",
  },
  {
    name: "libmpdec",
    traces: ["libmpdec: internal error"],
    notice: /Stefan Krah/,
    licence: "BSD-2-Clause",
  },
  {
    name: "libxml2",
    traces: ["chunk is not well balanced"],
    notice: /Daniel Veillard/,
    licence: "MIT",
  },
  {
    name: "LLVM's C++ library",
    traces: ["libc++abi: "],
    notice: /LLVM Exceptions to the Apache/,
    licence: "Apache-2.0 WITH LLVM-exception",
  },
  {
    name: "Mbed TLS",
    traces: ["Mbed TLS "],
    notice: /Mbed TLS/,
    licence: "Apache-2.0",
  },
  {
    name: "the Mersenne Twister",
    traces: [words(0, 0x9908b0df)],
    notice: /Makoto Matsumoto/,
    licence: "BSD-3-Clause",
  },
  {
    name: "mimalloc",
    traces: ["mimalloc: "],
    notice: /Daan Leijen/,
    licence: "MIT",
  },
  {
    // Emscripten adds it to a program's JavaScript for `-sLZ4`.
    name: "MiniLZ4",
    traces: ["MiniLZ4"],
    notice: /Pierre Curto/,
    licence: "MIT",
  },
  {
    name: "minizip",
    traces: ["Gilles Vollant"],
    notice: /Gilles Vollant/,
    licence: "Zlib",
  },
  {
    name: "Oniguruma",
    traces: ["too big wide-char value"],
    notice: /Kosako/,
    licence: "BSD-2-Clause",
  },
  {
    name: "PCRE2",
    traces: ["(*VERB) not recognized or malformed"],
    notice: /Philip Hazel/,
    licence: "BSD-3-Clause WITH PCRE2-exception",
  },
  {
    name: "Rust's standard library",
    traces: ["library/std/src/", "library/core/src/", "library/alloc/src/"],
    notice: /The Rust Project Developers \(see https:\/\/thanks\.rust-lang\.org\)/,
    licence: "MIT",
  },
  {
    name: "simdutf",
    traces: ["simdutf"],
    notice: /simdutf/,
    licence: "MIT",
  },
  {
    name: "SQLite",
    traces: ["SQLite format 3"],
    notice: /The author disclaims copyright to this source code|SQLite.{1,99}public domain/,
    licence: "blessing",
  },
  {
    // The digits of 2/π that musl, FreeBSD and Rust's `libm' reduce a large angle with; the error
    // function's `efx8', which Go has too.
    name: "Sun's mathematics",
    traces: [words(0xa2f983, 0x6e4e44, 0x1529fc, 0x2757d1), doubles(1.0270333367641007)],
    notice: /Sun Microsystems.{1,300} freely granted, provided that this notice is preserved/,
    licence: "SunPro",
  },
  {
    name: "TRE, musl's regular expressions",
    traces: ["No match\0Invalid regexp"],
    notice: /Ville Laurikari/,
    licence: "BSD-2-Clause",
  },
  {
    name: "TypeScript's declarations of the DOM",
    traces: ["interface HTMLElementTagNameMap"],
    notice: /WHATWG.{1,99} Creative Commons Attribution 4\.0/,
    licence: "CC-BY-4.0 AND W3C-20150513",
  },
  {
    name: "Typst's citation styles",
    traces: ["creativecommons.org/licenses/by-sa/3.0"],
    notice: /Citation Style Language/,
    licence: "CC-BY-SA-3.0",
  },
  {
    name: "wicked-good-xpath, in Speech Rule Engine",
    traces: ["wgxpath"],
    notice: /Cybozu Labs/,
    licence: "MIT",
  },
  {
    name: "xmldom",
    traces: ["[xmldom "],
    notice: /jindw/,
    licence: "MIT",
  },
  {
    // The start of its secret. It is also in zstd and in crates of the same algorithm.
    name: "xxHash",
    traces: [hex("b8fe6c3923a44bbe7c01812cf721ad1c")],
    notice: /Yann Collet|xxhash-rust|Meta Platforms/,
    licence: "BSD-2-Clause OR BSD-3-Clause OR BSL-1.0",
  },
  {
    name: "zlib",
    traces: [/* its two halves */ "deflate 1.", "inflate 1."],
    notice: /Jean-loup Gailly/,
    licence: "Zlib",
  },
  {
    name: "zstd",
    traces: ["Unknown frame descriptor"],
    notice: /Meta Platforms|Facebook/,
    licence: "BSD-3-Clause",
  },
];

/** Up to its disclaimer, the text has no clause on endorsement, which makes it the BSD-3-Clause. */
const TWO_CLAUSES =
  /Redistributions? of source code must retain(?:(?!endorse|SUCH DAMAGE).){1,1900}SUCH DAMAGE/i;
const WITHOUT_ENDORSEMENT =
  /[Rr]edistributions? of source code must.{1,900}used to endorse or promote products/;
const UNICODE =
  /Unicode, Inc.{1,900}to any person obtaining a copy of (?:the Unicode )?data files/i;
const lesser = (version: string) =>
  new RegExp(`GNU (?:LESSER|LIBRARY) GENERAL PUBLIC LICENSE Version ${version}, `, "i");

/** Words of the text of each licence that a package may hold, as `plain` gives them. */
export const TEXTS: Readonly<Record<string, RegExp>> = {
  "0BSD": /for any purpose with or without fee is hereby granted\. THE SOFTWARE/,
  "AML-glslang": /NVIDIA grants you a personal, non-exclusive license/,
  APAFML: /Font Metrics.{1,400}Adobe|Adobe.{1,400}(?:AFM|Font Metrics)/,
  "Apache-1.0": /software developed by the Apache Group/,
  "Apache-2.0": /Apache License,? Version 2\.0, January 2004/,
  "Apache-2.0 WITH LLVM-exception": /LLVM Exceptions to the Apache 2\.0 License/,
  "BSD-2-Clause": TWO_CLAUSES,
  "BSD-3-Clause": WITHOUT_ENDORSEMENT,
  "BSD-3-Clause WITH PCRE2-exception": /EXEMPTION FOR BINARY LIBRARY-LIKE PACKAGES/i,
  "BSD-3-Clause-Open-MPI": /no reassurances that the source code provided does not infringe/,
  "BSD-4-Clause-UC": /This product includes software developed by the University of California/,
  "BSL-1.0": /Boost Software License - Version 1\.0/,
  Beerware: /THE BEER-WARE LICENSE/,
  "Bitstream-Vera": /Bitstream Vera/,
  "Boehm-GC": /THIS MATERIAL IS PROVIDED AS IS, WITH ABSOLUTELY NO WARRANTY/,
  "Brian-Gladman-3-Clause": /Gladman.{1,900}distribution and use/i,
  "CC-BY-3.0": /Creative Commons.{1,99}Attribution.{1,99}3\.0/i,
  "CC-BY-4.0": /Creative Commons Attribution 4\.0 International/,
  "CC-BY-SA-3.0": /Attribution-ShareAlike 3\.0/,
  "CC0-1.0": /CC0|creativecommons\.org\/publicdomain\/zero\/1\.0/,
  "CPL-1.0": /Common Public License Version 1\.0/i,
  "EPL-1.0": /Eclipse Public License -v 1\.0|Eclipse Public License - v 1\.0/i,
  "EPL-2.0": /Eclipse Public License - v 2\.0/i,
  "EUPL-1.2": /EUROPEAN UNION PUBLIC LICENCE v\. 1\.2/i,
  FSFAP:
    /are permitted in any medium without royalty provided the copyright notice and this notice/,
  FTL: /The FreeType Project LICENSE/i,
  "GPL-2.0-only WITH Classpath-exception-2.0": /"CLASSPATH" EXCEPTION TO THE GPL/i,
  "GPL-3.0-only": /GNU GENERAL PUBLIC LICENSE Version 3, 29 June 2007/,
  "GPL-3.0-or-later": /GNU GENERAL PUBLIC LICENSE Version 3, 29 June 2007/,
  "GPL-3.0-or-later WITH Bison-exception-2.2": /special exception.{1,200}parser skeleton/,
  "GPL-3.0-or-later WITH Font-exception-2.0": /embed this font or unaltered portions of this font/,
  "GPL-3.0-or-later WITH GCC-exception-3.1": /GCC RUNTIME LIBRARY EXCEPTION/,
  HPND: /and without fee is hereby granted|hereby granted without fee/,
  "HPND-sell-variant": /distribute,? and sell this software and its documentation/,
  ICU: /ICU License|shall not be used in advertising or otherwise to promote the sale/,
  IJG: /work of the Independent JPEG Group/,
  ISC: /for any purpose with or without fee is hereby granted, provided/,
  "LGPL-2.0-only WITH OCaml-LGPL-linking-exception": lesser("2"),
  "LGPL-2.0-or-later": lesser("[23](?:\\.1)?"),
  "LGPL-2.1-only": lesser("2\\.1"),
  "LGPL-2.1-only WITH OCaml-LGPL-linking-exception":
    /special exception to the GNU (?:Lesser|Library)/i,
  "LGPL-2.1-or-later": lesser("2\\.1"),
  "LGPL-2.1-or-later WITH OCaml-LGPL-linking-exception":
    /special exception to the GNU (?:Lesser|Library)/i,
  "LGPL-3.0-only": lesser("3"),
  "LGPL-3.0-only WITH LGPL-3.0-linking-exception":
    /special exception to the GNU Lesser General Public License version 3/i,
  "LGPL-3.0-or-later": lesser("3"),
  "LPPL-1.3c": /LaTeX Project Public License/,
  "LicenseRef-ATT-Loess": /AT&T/,
  "LicenseRef-Boeing-Defpackage": /Boeing/,
  "LicenseRef-HOL-Light": /HOL Light/i,
  "LicenseRef-MIT-Symbolics-Loop": /Symbolics/,
  "LicenseRef-Olin-Shivers": /Olin Shivers/,
  "LicenseRef-Public-Domain":
    /(?<!unencumbered software released )(?:in|into) the public domain|dedicated to the public domain/i,
  "LicenseRef-RFC-3492": /RFC 3492/,
  "LicenseRef-Scott-E-Lee": /Scott E\. Lee/,
  "LicenseRef-Yves-Codet":
    /Yves Codet.{1,400}freely use, copy, modify and\/or distribute this file/,
  "LicenseRef-W3C-Document": /W3C.{1,20}Document/i,
  MIT: /Permission is hereby granted, free of charge, to any person obtaining a copy/i,
  "MIT-0": /furnished to do so\. THE SOFTWARE IS PROVIDED/i,
  "MIT-Khronos-old": /MODIFICATIONS TO THIS FILE MAY MEAN IT NO LONGER ACCURATELY REFLECTS KHRONOS/,
  "MIT-CMU": /licensed under the open source MIT-CMU License/,
  "MIT-Wu": /Tom Wu/,
  "MIT-open-group": /the name of The Open Group shall not be used in advertising/,
  "MPL-2.0": /Mozilla Public License,? Version 2\.0/i,
  "OFL-1.1": /SIL OPEN FONT LICENSE Version 1\.1/,
  "OLDAP-2.8": /OpenLDAP Public License Version 2\.8/,
  "PSF-2.0": /PYTHON SOFTWARE FOUNDATION LICENSE VERSION 2/,
  PostgreSQL: /without a written agreement is hereby granted/,
  SMLNJ: /STANDARD ML OF NEW JERSEY COPYRIGHT/i,
  "Spencer-94": /Henry Spencer/,
  SunPro: /freely granted, provided that this notice is preserved/,
  TCL: /Regents of the University of California, Sun Microsystems/,
  "Unicode-3.0": UNICODE,
  "Unicode-DFS-2015": UNICODE,
  "Unicode-DFS-2016": UNICODE,
  "W3C-20150513": /W3C.{1,400}obtaining and\/or copying this work/,
  WTFPL: /DO WHAT THE FUCK YOU WANT TO PUBLIC LICENSE/,
  Xfig: /Supoj Sutanthavibul/,
  Unlicense: /This is free and unencumbered software released into the public domain/i,
  Zlib: /origin of this software must not be misrepresented/,
  blessing: /The author disclaims copyright to this source code/,
  "bzip2-1.0.6": /Julian R? ?Seward/,
  "hyphen-bulgarian": /SOFTWARE IS PROVIDES "AS IS"/,
  dtoa: /provided that this entire notice is included in all copies/,
  "libpng-2.0": /PNG Reference Library License version 2/i,
  libtiff: /Sam Leffler.{1,99}Silicon Graphics/,
};

/** A text on one line, without what makes it a comment. */
export const plain = (text: string) =>
  text.replace(/^[ \t]*(?:\/?\*+\/?|\/\/+|#+|;+|--)?[ \t]*/gm, "").replace(/\s+/g, " ");

/** The parts of an SPDX expression at one of its words, outside parentheses. */
function split(expression: string, word: "AND" | "OR"): string[] {
  const parts = [""];
  let depth = 0;
  for (const token of expression.split(/([()]|\s+(?:AND|OR)\s+)/)) {
    if (depth === 0 && token.trim() === word) parts.push("");
    else parts[parts.length - 1] += token;
    if (token === "(") depth++;
    if (token === ")") depth--;
  }
  return parts.map((part) => part.trim());
}

/** Whether an SPDX expression holds, where `holds` answers for one licence. */
export function met(expression: string, holds: (licence: string) => boolean): boolean {
  for (const [word, all] of [
    ["OR", false],
    ["AND", true],
  ] as const) {
    const parts = split(expression, word);
    if (parts.length > 1)
      return all ? parts.every((p) => met(p, holds)) : parts.some((p) => met(p, holds));
  }
  return /^\(.*\)$/.test(expression)
    ? met(expression.slice(1, -1).trim(), holds)
    : holds(expression);
}

/** The licences that an SPDX expression names. */
const named = (expression: string) =>
  expression.split(/[()]|\s(?:AND|OR)\s/).flatMap((licence) => licence.trim() || []);

/** What names a part and its licence: `serde 1.0.228 MIT OR Apache-2.0`, `golang.org/x/sys v0.1.0 - ISC`. */
const PART = /^([\w@./-]+) v?(\d+\.\d+\.\d+[\w.+-]*) (?:- )?((?:\(|[A-Z0-9])[\w.+() /-]*)$/gm;

/**
 * Roslyn's lists all that its repository uses, and little of it is in the compiler. Lavapipe draws for ManimGX on a
 * desktop, and the wheel for the browser has only its notice.
 */
const NOT_SHIPPED = /^roslyn\.|\/LICENSE-LAVAPIPE$/;

/** What a package's own code is under: the first part of each `license`. */
const OWN = "(MIT OR Apache-2.0)";

/** The names of the libraries that leave a trace in the files. */
export function held(files: Iterable<Content>): Map<string, string> {
  const found = new Map<string, string>();
  for (const { path, bytes } of files)
    for (const { name, traces } of LIBRARIES)
      if (!found.has(name) && traces.some((trace) => bytes.includes(trace, 0, "latin1")))
        found.set(name, path);
  return found;
}

/** What a package says of what it bundles. */
export interface Said {
  license: string;
  /** Its licences and notices, by file. */
  texts: ReadonlyMap<string, string>;
  /** Its `<name>.SOURCE.txt`, or an empty text. */
  source: string;
}

/** What a package does not say, with the libraries that `held` found in it. */
export function unsaid(
  { license, texts, source }: Said,
  libraries: ReadonlyMap<string, string>,
): string[] {
  const found: string[] = [];
  const [own, ...parts] = split(license, "AND");
  if (own !== OWN) found.push(`its licence does not begin with ${OWN}, its own code's`);
  const allowed = new Set(parts.flatMap(named));
  const text = plain([...texts.values()].join("\n"));

  for (const { name, notice, licence } of LIBRARIES) {
    const where = libraries.get(name);
    if (where === undefined) continue;
    if (!notice.test(text)) found.push(`${where} holds ${name}, whose notice is in no text`);
    if (!met(licence, (one) => allowed.has(one)))
      found.push(`${where} holds ${name}, and its licence does not say ${licence}`);
  }

  for (const [file, content] of texts) {
    if (NOT_SHIPPED.test(file)) continue;
    for (const [, part, version, written = ""] of content.matchAll(PART)) {
      const licence = written
        // A patent grant beside the BSD-3-Clause, which asks for nothing.
        .replace(" AND LicenseRef-scancode-google-patent-license-golang", "")
        // Old ways to write a choice, and "or later".
        .replaceAll("/", " OR ")
        .replaceAll("+", "");
      if (!met(licence, (one) => allowed.has(one)))
        found.push(`its licence does not allow ${part} ${version}, ${licence} (${file})`);
      if (!met(licence, (one) => !asksForSource(one)) && !source.includes(`${part} ${version}`))
        found.push(`its SOURCE.txt does not name ${part} ${version}, ${licence}`);
    }
  }

  for (const part of parts) {
    const licences = named(part);
    for (const licence of licences)
      if (!Object.hasOwn(TEXTS, licence)) found.push(`npm/licences.ts has no text of ${licence}`);
    if (!met(part, (one) => TEXTS[one]?.test(text) ?? true))
      found.push(`it has no text of ${part}`);
    if (licences.every(asksForSource) && !licences.some((one) => source.includes(one)))
      found.push(`its SOURCE.txt (modules/languages/_source.nix) names nothing under ${part}`);
  }
  return found;
}
