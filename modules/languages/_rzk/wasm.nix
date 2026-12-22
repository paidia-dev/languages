# Rzk for WebAssembly: `rzk.wasm' and its JavaScript glue `jsffi.mjs', the `rzk' library of the
# release with its checkers and its language server, behind a small `Main' of ours
# (languages/rzk/haskell), built by GHC's own WebAssembly backend (ghc-wasm-meta's GHC 9.12) as a
# reactor, as Rzk's own rzk-js builds its playground's checker. rzk-js has the checker alone, with
# the language server off, because the `lsp' package needs `network', which does not build for WASI;
# lsp 2.7, the last release without it, does build. No patch.
#
# The build:
#   - The Hackage packages (hackage.nix) are fetched by hash, each with the .cabal revision cabal's
#     index had, and built as local packages with no package index (`active-repositories: :none').
#     The `allow-newer' and `installed' constraints are ghc-wasm-meta's (its cabal.project.local).
#     The programs, test suites and extra libraries of rzk, lsp, lsp-types and vector are cut from
#     their .cabal files, so that cabal does not look for their dependencies.
#   - Template Haskell (lens, lsp-types, kind-generics) runs through GHC's external interpreter in
#     Node.js, which loads libraries as shared objects: they are built shared, as ghc-wasm-meta's
#     cabal.th.config says.
#   - `post-link.mjs' turns the module's `ghc_wasm_jsffi' section into `jsffi.mjs'. It runs before
#     wasm-opt, which drops that section.
#
# To move to a newer Rzk: change `version' and the hash, and redo the solve outside the sandbox:
# unpack the source, cut rzk.cabal and the two lsp packages as here, write a cabal.project with
# `packages: rzk main lsp-… lsp-types-…', an `index-state', `tests: False' and ghc-wasm-meta's
# cabal.project.local, then `cabal update' and `cabal build --dry-run exe:rzk-playground' with the
# compiler's flags below. Write hackage.nix from dist-newstyle/cache/plan.json: each `repo-tar'
# package that the program depends on, its tarball's hash, and the latest .cabal revision at the
# index-state (Hackage's `/package/<p>/revisions/' gives each one's sha256).
{
  inputs,
  lib,
  pkgs,
}:
let
  version = "0.11.5";
  ghcWasm = pkgs.callPackage "${inputs.ghc-wasm-meta}/pkgs/wasm32-wasi-ghc.nix" { flavour = "9.12"; };
  cabal = pkgs.callPackage "${inputs.ghc-wasm-meta}/pkgs/cabal.nix" { };
  binaryen = pkgs.callPackage "${inputs.ghc-wasm-meta}/pkgs/binaryen.nix" { };

  # Each package's tarball, and its revised .cabal file where there is one,
  # unpacked as `deps/<name>-<version>/'.
  unpack = lib.concatStringsSep "\n" (
    lib.mapAttrsToList (
      pv: p:
      let
        name = lib.head (lib.match "(.*)-[0-9.]+" pv);
        tarball = pkgs.fetchurl {
          url = "https://hackage.haskell.org/package/${pv}/${pv}.tar.gz";
          inherit (p) hash;
        };
        revised = pkgs.fetchurl {
          url = "https://hackage.haskell.org/package/${pv}/revision/${toString p.revision}.cabal";
          hash = p.revisionHash;
        };
      in
      "tar xzf ${tarball} -C deps"
      + lib.optionalString (p ? revision) "\ncp ${revised} deps/${pv}/${name}.cabal"
    ) (import ./hackage.nix)
  );
in
pkgs.stdenvNoCC.mkDerivation {
  pname = "rzk-wasm";
  inherit version;
  src = pkgs.fetchFromGitHub {
    owner = "rzk-lang";
    repo = "rzk";
    tag = "v${version}";
    hash = "sha256-irpMOfikSyb/Nf+Xd6FyeUw4/IO+NUUYsneD+9wAaPE=";
  };
  nativeBuildInputs = [
    ghcWasm
    cabal
    binaryen
    # GHC's link step runs post-link.mjs, which is a Node.js script.
    pkgs.nodejs
  ];
  postPatch = ''
    # Keep a .cabal file's stanzas but those whose header line matches $1. Hackage's revisions end
    # their lines as Windows does.
    without() {
      awk -v drop="$1" '{ sub(/\r$/, "") } /^[A-Za-z]/ { keep = !($0 ~ drop) } keep' $2 > cut.cabal
      mv cut.cabal $2
    }
    mkdir deps
    ${unpack}
    without '^(executable|test-suite|benchmark) ' rzk/rzk.cabal
    without '^(executable|test-suite|benchmark) ' "$(echo deps/lsp-[0-9]*/lsp.cabal)"
    without '^(executable|test-suite|benchmark) |^library (metamodel|lsp-types-quickcheck)$' \
      "$(echo deps/lsp-types-*/lsp-types.cabal)"
    without '^(test-suite|benchmark) |^library benchmarks-O2$' "$(echo deps/vector-[0-9]*/vector.cabal)"
    cp -r ${../../../languages/rzk/haskell} main
    {
      echo "packages: rzk main deps/*/"
      echo "active-repositories: :none"
      printf '%s\n' "tests: False" "benchmarks: False"
      cat ${inputs.ghc-wasm-meta}/cabal.project.local
    } > cabal.project
  '';
  buildPhase = ''
    runHook preBuild
    export HOME=$TMPDIR CABAL_DIR=$TMPDIR/cabal
    mkdir -p $CABAL_DIR
    printf '%s\n' "jobs: $NIX_BUILD_CORES" "shared: True" "library-for-ghci: False" \
      "executable-stripping: False" "library-stripping: False" > $CABAL_DIR/config
    cabal build exe:rzk-playground \
      --with-compiler=wasm32-wasi-ghc --with-hc-pkg=wasm32-wasi-ghc-pkg \
      --with-hsc2hs=wasm32-wasi-hsc2hs
    wasm="$(find dist-newstyle -name rzk-playground.wasm -path '*wasm32-wasi*')"
    "$(wasm32-wasi-ghc --print-libdir)/post-link.mjs" -i "$wasm" -o jsffi.mjs
    wasm-opt -O3 "$wasm" -o rzk.wasm
    runHook postBuild
  '';
  installPhase = ''
    mkdir $out
    cp rzk.wasm jsffi.mjs $out/
    cp rzk/LICENSE $out/rzk.LICENSE
    cp ${pkgs.spdx-license-list-data.text}/text/LGPL-3.0-or-later.txt $out/gmp.LICENSE
    # The licences of what it links: Hackage's packages, GHC's own libraries and runtime, whose texts
    # are nearly all the same, and the C libraries of its sysroot: wasi-libc, which holds musl (its
    # texts are the same from version to version), and libffi-wasm.
    for dir in deps/*; do
      f=$(find $dir -maxdepth 2 -iname 'licen[cs]e*' -printf '%d %p\n' | sort | head -n 1 | cut -d ' ' -f 2)
      [ -n "$f" ] || { echo "no licence text for $dir" >&2; exit 1; }
      printf '==== %s ====\n\n%s\n\n' "$(basename $dir)" "$(cat "$f")"
    done > $out/rzk.THIRD-PARTY-NOTICES.txt
    printf '==== xxHash, in hashable ====\n\n%s\n\n' \
      "$(sed -n '2,/\*\//p' deps/hashable-*/xxHash-*/xxhash.h)" >> $out/rzk.THIRD-PARTY-NOTICES.txt
    for hash in $(sha256sum ${ghcWasm}/lib/doc/*/*/LICENSE | cut -d ' ' -f 1 | sort -u); do
      files=$(sha256sum ${ghcWasm}/lib/doc/*/*/LICENSE | grep "^$hash" | cut -d ' ' -f 3)
      printf '==== %s ====\n\n%s\n\n' \
        "$(for f in $files; do basename "$(dirname $f)"; done | paste -sd ' ')" \
        "$(cat "$(echo "$files" | head -n 1)")"
    done >> $out/rzk.THIRD-PARTY-NOTICES.txt
    for f in LICENSE{,-APACHE-LLVM,-MIT} libc-top-half/musl/COPYRIGHT \
      libc-bottom-half/cloudlibc/LICENSE fts/musl-fts/COPYING; do
      [ -s ${pkgs.wasilibc.src}/$f ] || { echo "wasi-libc has no $f" >&2; exit 1; }
      printf '==== wasi-libc/%s ====\n\n%s\n\n' $f "$(cat ${pkgs.wasilibc.src}/$f)"
    done >> $out/rzk.THIRD-PARTY-NOTICES.txt
    printf '==== libffi-wasm ====\n\n%s\n' "$(sed 's/<year> <copyright holders>/2022-2026 Cheng Shao/' \
      ${pkgs.spdx-license-list-data.text}/text/MIT.txt)" >> $out/rzk.THIRD-PARTY-NOTICES.txt
  '';
  passthru = { inherit version; };
}
