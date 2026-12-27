# Licences of the Haskell package

The package ships GHC 9.14 for WebAssembly (ghc-wasm-meta's binary distribution of
the compiler) and, when a site asks for them, Hackage packages: each one's licence
file is in `licenses/<package>/`. The texts for the libraries that the compiler comes with, in C and
in Haskell, are in `haskell.THIRD-PARTY-NOTICES.txt`. The parts and their licences:

| Part | Licence (SPDX) |
|---|---|
| GHC 9.14 (the GHC API, `libHSghc`, the driver's dependencies) | BSD-3-Clause |
| The boot libraries (`base`, `containers`, `text`, `bytestring`, `time`, `transformers`, `mtl`, `stm`, `template-haskell`, …) | BSD-3-Clause |
| `ghc-internal`, `ghc-prim`, `ghc-bignum` and the runtime system (`rts`) | BSD-3-Clause |
| GMP, in `ghc-internal`, for large integers (`gmp.LICENSE`; `haskell.SOURCE.txt` says where its source is) | LGPL-3.0-or-later |
| `libc.so`, `libdl.so` (wasi-libc, which holds musl) | Apache-2.0 WITH LLVM-exception AND Apache-2.0 AND MIT AND BSD-2-Clause AND ISC AND SunPro |
| `libc++.so`, `libc++abi.so` (LLVM) | Apache-2.0 WITH LLVM-exception |
| `libffi.so` | MIT |
| `libplayground.so` (the driver module) | BSD-3-Clause (from GHC's `playground001` test, built with the same toolchain) |
| Hackage packages (`libHS<package>-….so`, `.dyn_hi`; none unless requested) | each package's own: `licenses/` |
| `browser_wasi_shim` (bundled into `ghc.mjs`; `LICENSE-MIT`, `LICENSE-APACHE`) | MIT OR Apache-2.0 |
| `dyld.mjs`, `prelude.mjs`, `post-link.mjs` (bundled into `ghc.mjs`) | GHC's (BSD-3-Clause) |
| `worker.js` and the rest of this package | MIT OR Apache-2.0 |
| The grammar, language-haskell's (`haskell.tmLanguage.LICENSE`) | BSD-3-Clause |

The package's own code is MIT OR Apache-2.0; the other parts keep their licences.

## GHC's licence (BSD-3-Clause)

The Glasgow Haskell Compiler License

Copyright 2002, The University Court of the University of Glasgow.
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

- Redistributions of source code must retain the above copyright notice,
  this list of conditions and the following disclaimer.

- Redistributions in binary form must reproduce the above copyright notice,
  this list of conditions and the following disclaimer in the documentation
  and/or other materials provided with the distribution.

- Neither name of the University nor the names of its contributors may be
  used to endorse or promote products derived from this software without
  specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE UNIVERSITY COURT OF THE UNIVERSITY OF
GLASGOW AND THE CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES,
INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE
UNIVERSITY COURT OF THE UNIVERSITY OF GLASGOW OR THE CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT
LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY
OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH
DAMAGE.
