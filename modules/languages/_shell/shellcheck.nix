# ShellCheck for WebAssembly: `shellcheck.wasm', the `shellcheck' executable of the release's
# source from Hackage, built by GHC's own WebAssembly backend (ghc-wasm-meta's GHC 9.10, as
# _agda/wasm.nix) and optimised by `wasm-opt -Oz'. No patch: upstream's own `striptests', which
# its release builds run too, takes out the unit tests in the sources, and with them Template
# Haskell.
#
# The Hackage packages (hackage.nix) are fetched by hash, each with the .cabal revision cabal's
# index had, and built as local packages with no package index (`active-repositories: :none').
# The `allow-newer' and `installed' constraints are ghc-wasm-meta's (its cabal.project.local).
#
# To move to a newer ShellCheck: change `version' and the hash, and redo the solve outside the
# sandbox, as ../agda.nix says for Agda: unpack the tarball, run `./striptests', write a
# cabal.project with `packages: .', `tests: False', an `index-state' and ghc-wasm-meta's
# cabal.project.local, then `cabal update' and `cabal build --dry-run exe:shellcheck' with the
# compiler's flags below, and write hackage.nix from dist-newstyle/cache/plan.json.
{
  inputs,
  lib,
  pkgs,
}:
let
  version = "0.12.0";
  ghcWasm = pkgs.callPackage "${inputs.ghc-wasm-meta}/pkgs/wasm32-wasi-ghc.nix" { flavour = "9.10"; };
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
  pname = "shellcheck-wasm";
  inherit version;
  src = pkgs.fetchurl {
    url = "https://hackage.haskell.org/package/ShellCheck-${version}/ShellCheck-${version}.tar.gz";
    hash = "sha256-qCSQCHxatrmZKtLbBcCWbJKnUi6fNJP/LkFpBOROMOk=";
  };
  nativeBuildInputs = [
    ghcWasm
    cabal
    binaryen
  ];
  postPatch = ''
    bash ./striptests
    mkdir deps
    ${unpack}
    {
      echo "packages: . deps/*/"
      echo "active-repositories: :none"
      printf '%s\n' "tests: False" "benchmarks: False"
      cat ${inputs.ghc-wasm-meta}/cabal.project.local
    } > cabal.project
  '';
  buildPhase = ''
    runHook preBuild
    export HOME=$TMPDIR CABAL_DIR=$TMPDIR/cabal
    mkdir -p $CABAL_DIR
    printf '%s\n' "jobs: $NIX_BUILD_CORES" "shared: False" "library-for-ghci: False" > $CABAL_DIR/config
    cabal build exe:shellcheck \
      --with-compiler=wasm32-wasi-ghc --with-hc-pkg=wasm32-wasi-ghc-pkg \
      --with-hsc2hs=wasm32-wasi-hsc2hs
    wasm-opt -Oz "$(find dist-newstyle -name shellcheck.wasm -path "*wasm32-wasi*")" -o shellcheck.wasm
    runHook postBuild
  '';
  installPhase = ''
    mkdir $out
    cp shellcheck.wasm $out/
    cp LICENSE $out/shellcheck.LICENSE
    cp ${pkgs.spdx-license-list-data.text}/text/LGPL-3.0-or-later.txt $out/gmp.LICENSE
    # The licences of what it links: Hackage's packages, GHC's own libraries and runtime, whose texts
    # are nearly all the same, and the C libraries of its sysroot: wasi-libc, which holds musl (its
    # texts are the same from version to version), and libffi-wasm.
    for dir in deps/*; do
      f=$(find $dir -maxdepth 1 -iname 'licen[cs]e*' | sort | head -n 1)
      [ -n "$f" ] || { echo "no licence text for $dir" >&2; exit 1; }
      printf '==== %s ====\n\n%s\n\n' "$(basename $dir)" "$(cat "$f")"
    done > $out/shellcheck.THIRD-PARTY-NOTICES.txt
    for hash in $(sha256sum ${ghcWasm}/lib/doc/*/*/LICENSE | cut -d ' ' -f 1 | sort -u); do
      files=$(sha256sum ${ghcWasm}/lib/doc/*/*/LICENSE | grep "^$hash" | cut -d ' ' -f 3)
      printf '==== %s ====\n\n%s\n\n' \
        "$(for f in $files; do basename "$(dirname $f)"; done | paste -sd ' ')" \
        "$(cat "$(echo "$files" | head -n 1)")"
    done >> $out/shellcheck.THIRD-PARTY-NOTICES.txt
    for f in LICENSE{,-APACHE-LLVM,-MIT} libc-top-half/musl/COPYRIGHT \
      libc-bottom-half/cloudlibc/LICENSE fts/musl-fts/COPYING; do
      [ -s ${pkgs.wasilibc.src}/$f ] || { echo "wasi-libc has no $f" >&2; exit 1; }
      printf '==== wasi-libc/%s ====\n\n%s\n\n' $f "$(cat ${pkgs.wasilibc.src}/$f)"
    done >> $out/shellcheck.THIRD-PARTY-NOTICES.txt
    printf '==== libffi-wasm ====\n\n%s\n' "$(sed 's/<year> <copyright holders>/2022-2026 Cheng Shao/' \
      ${pkgs.spdx-license-list-data.text}/text/MIT.txt)" >> $out/shellcheck.THIRD-PARTY-NOTICES.txt
  '';
  passthru = { inherit version; };
}
