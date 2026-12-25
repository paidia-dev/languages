---
paths:
  - "REUSE.toml"
  - "**/package.json"
  - "modules/languages/**"
  - "nix/inputs/**"
---

# The licences allowed here

AGENTS.md rule 7 binds; this is its list. Any licence not named here: ask first.

A new dependency or vendored file must be one of: MIT, BSD,
Apache-2.0, LGPL, GPL-3.0 (a bundled toolchain only), EUPL-1.2, MPL-2.0, and permissive ones
like them (ISC, Zlib, 0BSD, BSL-1.0, Unicode-3.0, CC0-1.0, Unlicense); for fonts also OFL-1.1,
for data also the W3C Document licence (the author, 2026-12-02). For a bundled toolchain
shipped unmodified, also PHP-3.01, GPL-2.0-only WITH Classpath-exception-2.0, EPL-1.0 and
EPL-2.0 (L20); OpenJDK's `java.base` classes under the second also as Scala's class path
(L30), and OpenJDK's javac, translated to WebAssembly by TeaVM with small published patches (the
author, 2026-12-21; L38). For Pyodide's wheels of a Python package's `packages`, also MIT-CMU (Pillow)
and PSF-2.0 (matplotlib); for libraries and fonts bundled unmodified inside an approved
package, also FTL, IJG, Qhull, Bitstream-Vera, LicenseRef-BaKoMa, Knuth-CTAN and APAFML
(L28). For MathComp in the Rocq packages, also CECILL-B (the author, 2026-12-18).
For code inside a bundled toolchain, also `dtoa` (David M. Gay's number conversion) and
`ICU` (the author, 2026-12-21), `TCL`, `Apache-1.0`, `OLDAP-2.8`, `BSD-4-Clause-UC`,
`Beerware`, `PostgreSQL`, `Brian-Gladman-3-Clause`, `bzip2-1.0.6` and Scott E. Lee's terms for
his calendar code, `LicenseRef-Scott-E-Lee`, `Spencer-94`, `SunPro`, `Unicode-DFS-2015`,
`Unicode-DFS-2016`, `CPL-1.0` (CSDP), `GPL-2.0-only WITH Linux-syscall-note` (the kernel's
headers), HOL Light's old licence, `LicenseRef-HOL-Light`, `BlueOak-1.0.0`, `HPND`, `SMLNJ`,
`Boehm-GC`, `PSF-2.0`, MIT's and Symbolics' notices on `loop`, `LicenseRef-MIT-Symbolics-Loop`,
Boeing's on `defpackage`, `LicenseRef-Boeing-Defpackage`, the Internet Society's on RFC 3492's
sample code, `LicenseRef-RFC-3492`, `MIT-Wu` (Dart's `BigInt`), `Xfig` (R's X-splines),
`libpng-2.0`, `HPND-sell-variant` (Fontconfig), AT&T's notice on R's `loess`,
`LicenseRef-ATT-Loess`, the word "Unlimited" on R's packages KernSmooth and boot,
`LicenseRef-Unlimited`, Olin Shivers' notice on the vector sort in Chez Scheme,
`LicenseRef-Olin-Shivers`, `CC-BY-3.0` (the division of large integers in Chez Scheme), and code
its author put in the public domain, `LicenseRef-Public-Domain` (the author, 2026-12-22).

A package carries the text of each licence of what it bundles, as a file beside its own. Under the GPL,
LGPL, MPL, EPL and EUPL it also says where the source is: `<name>.SOURCE.txt`, written by
`modules/languages/_source.nix`. `_ocaml-licences.nix` and `_haskell-licences.nix` gather the texts of what OCaml
and GHC link. `checks.npm` fails without them.
