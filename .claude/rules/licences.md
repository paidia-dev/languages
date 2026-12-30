---
paths:
  - "REUSE.toml"
  - "**/package.json"
  - "modules/languages/**"
  - "nix/inputs/**"
  - "languages/**/*.{tmLanguage.json,patch}"
  - "npm/licences.ts"
---

# The licences allowed here

AGENTS.md rule 7 binds; this is its list. Any licence not named here: ask first. Each stands here by its
SPDX identifier, as a package's `license` writes it: `checks.licence-names` fails for a package whose
`license` has another.

A new dependency or vendored file must be under one of these: `MIT`, `BSD-2-Clause`, `BSD-3-Clause`,
`Apache-2.0` (also `Apache-2.0 WITH LLVM-exception` and `BSD-3-Clause WITH PCRE2-exception`), the LGPL
(`LGPL-2.0-only`, `LGPL-2.0-or-later`, `LGPL-2.1-only`, `LGPL-2.1-or-later`, `LGPL-3.0-only`,
`LGPL-3.0-or-later`; for OCaml's libraries with a linking exception,
`LGPL-2.0-only WITH OCaml-LGPL-linking-exception`, `LGPL-2.1-only WITH OCaml-LGPL-linking-exception`,
`LGPL-2.1-or-later WITH OCaml-LGPL-linking-exception`),
the GPL-3.0 (a bundled toolchain only: `GPL-3.0-only`, `GPL-3.0-or-later`,
`GPL-3.0-or-later WITH GCC-exception-3.1`, `GPL-3.0-or-later WITH Bison-exception-2.2`), `EUPL-1.2`, `MPL-2.0`,
and permissive ones like them (`ISC`, `Zlib`, `0BSD`, `BSL-1.0`, `Unicode-3.0`, `CC0-1.0`, `Unlicense`, `MIT-0`,
which is MIT without the duty to keep its notice, and `MIT-open-group`, which is MIT with the rule of `BSD-3-Clause`
that the holder's name advertises nothing: X.Org's names of colours; both 2026-12-29; `MIT-Khronos-old`, which is MIT
with a sentence on where the unchanged files are, and `AML-glslang`, NVIDIA's notice on glslang's preprocessor, which asks
what `BSD-3-Clause` asks and grants no patents: both 2026-12-30, L172);
for fonts also `OFL-1.1`, for data also the W3C Document licence, `LicenseRef-W3C-Document` (the author,
2026-12-02). For a bundled toolchain shipped unmodified, also `PHP-3.01` (none has it now),
`GPL-2.0-only WITH Classpath-exception-2.0`, `EPL-1.0` and `EPL-2.0` (L20); OpenJDK's `java.base` classes under
the second also as Scala's class path (L30), and OpenJDK's javac, translated to WebAssembly by TeaVM with
small published patches (the author, 2026-12-21; L38). For Pyodide's wheels of a Python package's `packages`,
also `MIT-CMU` (Pillow) and `PSF-2.0` (matplotlib); for libraries and fonts bundled unmodified inside an
approved package, also `FTL`, `IJG`, `Qhull`, `Bitstream-Vera`, `LicenseRef-BaKoMa`, `Knuth-CTAN`,
`APAFML` (L28) and `libtiff`, a notice like `HPND`'s (Pillow; 2026-12-30, L171). For MathComp in the Rocq packages, also `CECILL-B` (the author, 2026-12-18).
For code inside a bundled toolchain, also `dtoa` (David M. Gay's number conversion) and
`ICU` (the author, 2026-12-21), `TCL`, `Apache-1.0`, `OLDAP-2.8`, `BSD-4-Clause-UC`,
`Beerware`, `PostgreSQL`, `Brian-Gladman-3-Clause`, `bzip2-1.0.6` and Scott E. Lee's terms for
his calendar code, `LicenseRef-Scott-E-Lee`, `Spencer-94`, `SunPro`, `Unicode-DFS-2015`,
`Unicode-DFS-2016`, `CPL-1.0` (CSDP, and a solver inside Graphviz), `GPL-2.0-only WITH Linux-syscall-note` (the kernel's
headers), HOL Light's old licence, `LicenseRef-HOL-Light`, `BlueOak-1.0.0`, `HPND`, `SMLNJ`,
`Boehm-GC`, `PSF-2.0`, MIT's and Symbolics' notices on `loop`, `LicenseRef-MIT-Symbolics-Loop`,
Boeing's on `defpackage`, `LicenseRef-Boeing-Defpackage`, the Internet Society's on RFC 3492's
sample code, `LicenseRef-RFC-3492`, `MIT-Wu` (Dart's `BigInt`), `Xfig` (R's X-splines),
`libpng-2.0`, `HPND-sell-variant` (Fontconfig), AT&T's notice on R's `loess`,
`LicenseRef-ATT-Loess`, the word "Unlimited" on R's packages KernSmooth and boot,
`LicenseRef-Unlimited`, Olin Shivers' notice on the vector sort in Chez Scheme,
`LicenseRef-Olin-Shivers`, `CC-BY-3.0` (the division of large integers in Chez Scheme), and code
its author put in the public domain, `LicenseRef-Public-Domain` (the author, 2026-12-22), which SQLite's
authors do with a `blessing`.

For one part of one package each (the author, 2026-12-25; L78):

| Licence | Package | Part |
|---|---|---|
| `CC-BY-SA-3.0` | Typst | the citation styles and locales, unmodified data |
| `LPPL-1.3c` | Typst | the hyphenation patterns, unmodified data |
| `FSFAP` | Typst | the hyphenation patterns of American English and Norwegian, unmodified data |
| `hyphen-bulgarian` | Typst | the hyphenation patterns of Bulgarian, unmodified data |
| `LicenseRef-Yves-Codet` | Typst | the hyphenation patterns of Sanskrit, unmodified data |
| `WTFPL` | Typst | the syntax definition of GraphQL in the crate `two-face`, unmodified data |
| `CC-BY-4.0`, `W3C-20150513` | TypeScript, JavaScript | the declarations of the DOM inside TypeScript's compiler |
| `BSD-3-Clause-Open-MPI` | R | the notice of LAPACK |
| `W3C-20150513` | WebAssembly | the specification's texts on the instructions |
| `CC-BY-SA-3.0`, `LPPL-1.3c`, `FSFAP`, `hyphen-bulgarian`, `LicenseRef-Yves-Codet`, `WTFPL` | Python with Manim | the same data as in Typst's rows, in the Typst inside ManimGX's engine (2026-12-30; L171) |
| `LPPL-1.3c` | Python with Manim | the fonts of New Computer Modern but one, unmodified, in the same engine (2026-12-30; L171) |
| `GPL-3.0-or-later WITH Font-exception-2.0` | Python with Manim | the font NewCM10-Regular, unmodified, in the same engine; the exception leaves out the documents that hold the font (2026-12-30; L171) |
| `LGPL-3.0-only WITH LGPL-3.0-linking-exception` | Rocq | memprof-limits, linked into coq-lsp |

The author also allowed the W3C Community Final Specification Agreement in TypeScript (2026-12-25). No `license`
names it: Microsoft's notice has its text for the specification of background synchronization, whose
declarations the compiler no longer holds, and the build fails if they come back.

A package carries the text of each licence of what it bundles, as a file beside its own. Under the GPL,
LGPL, MPL, EPL and EUPL it also says where the source is: `<name>.SOURCE.txt`, written by
`modules/languages/_source.nix`. Helpers there gather the texts, and no module writes one by hand that a
helper gives: `_musl.nix`, `_gmp.nix`, `_mini-lz4.nix` (in Emscripten's JavaScript), `_crates/notices.nix` (a Rust program's crates and Rust's standard library),
`_crates/released.nix` (the same for a module that is fetched as its project built it),
`_grammar-notice.nix` (a grammar of Shiki's), `_ocaml-licences.nix` and `_haskell-licences.nix` (what OCaml and
GHC link) and `_cc/notices.py` (the notices inside source files). `checks.npm` fails without them: it looks for
well-known libraries in each package's files (`npm/licences.ts`, `docs/npm.md`).
