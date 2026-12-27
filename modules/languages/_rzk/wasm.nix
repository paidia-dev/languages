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
  version = "0.11.6";
  ghcWasm = pkgs.callPackage "${inputs.ghc-wasm-meta}/pkgs/wasm32-wasi-ghc.nix" {
    flavour = "9.12";
    # Its own choice is nixpkgs' newest, an alpha at times, whose npm nixpkgs' hook cannot read.
    nodejs_latest = pkgs.nodejs_26;
  };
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
    hash = "sha256-rjBJALFQqvKpZFniU+IXS2DN+4WX4joCveqIfe+WeSQ=";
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
  '';
  # The texts of what it holds, apart from the build.
  passthru.licences = import ../_haskell-licences.nix {
    inherit pkgs ghcWasm;
    name = "rzk";
    hackage = import ./hackage.nix;
  };
}
