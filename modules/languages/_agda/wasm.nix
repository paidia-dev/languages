# Agda for WebAssembly: `agda.wasm', the `agda' executable of the Agda 2.9.0
# release from Hackage, built by GHC's WebAssembly backend as Agda's own
# workflow builds it (.github/workflows/wasm.yml: ghc-wasm-meta's GHC 9.10,
# `wasm32-wasi-cabal build -foptimise-heavily'; Agda.cabal itself drops
# `filelock' and `-threaded' on wasm32), then optimised by `wasm-opt -Oz', as
# agda-wasm-dist did for the earlier releases. No patch.
#
# The build:
#   - The Hackage packages (hackage.nix) are fetched by hash, each with the
#     .cabal revision cabal's index had, and built as local packages with no
#     package index (`active-repositories: :none'). The `allow-newer' and
#     `installed' constraints are ghc-wasm-meta's (its cabal.project.local).
#   - alex and happy come from nixpkgs: `-fignore-build-tool-depends', the
#     flag Agda.cabal has for builds whose tools are on the PATH.
#   - `-fuse-xdg-data-home', as agda-wasm-dist and ghc-wasm-meta's own Agda
#     test build: the data directory is `$Agda_datadir/2.9.0', which Agda
#     fills with its built-in modules when it is missing. Without the flag it
#     is `$Agda_datadir' itself, or the build's path, and Agda writes nothing
#     into a directory that exists.
#   - Template Haskell (Agda embeds its built-in library with it) runs
#     through GHC's external interpreter in Node.js, which loads libraries as
#     shared objects: they are built shared, as ghc-wasm-meta's
#     cabal.th.config says.
{
  inputs,
  lib,
  pkgs,
}:
let
  version = "2.9.0";
  ghcWasm = pkgs.callPackage "${inputs.ghc-wasm-meta}/pkgs/wasm32-wasi-ghc.nix" {
    flavour = "9.10";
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
  pname = "agda-wasm";
  inherit version;
  src = pkgs.fetchurl {
    url = "https://hackage.haskell.org/package/Agda-${version}/Agda-${version}.tar.gz";
    hash = "sha256-zvIUPW/EIOLDJQu907/ifGypxkwRT7fLAOkZvbAZV1s=";
  };
  nativeBuildInputs = [
    ghcWasm
    cabal
    binaryen
    pkgs.alex
    pkgs.happy
  ];
  postPatch = ''
    mkdir deps
    ${unpack}
    {
      echo "packages: . deps/*/"
      echo "active-repositories: :none"
      # Local packages' test suites and benchmarks are not built, and their
      # dependencies (cyclic between QuickCheck, random and split) not solved.
      printf '%s\n' "tests: False" "benchmarks: False"
      cat ${inputs.ghc-wasm-meta}/cabal.project.local
    } > cabal.project
  '';
  buildPhase = ''
    runHook preBuild
    export HOME=$TMPDIR CABAL_DIR=$TMPDIR/cabal
    mkdir -p $CABAL_DIR
    printf '%s\n' "jobs: $NIX_BUILD_CORES" "shared: True" "library-for-ghci: False" > $CABAL_DIR/config
    cabal build exe:agda -foptimise-heavily -fuse-xdg-data-home -fignore-build-tool-depends \
      --with-compiler=wasm32-wasi-ghc --with-hc-pkg=wasm32-wasi-ghc-pkg \
      --with-hsc2hs=wasm32-wasi-hsc2hs
    wasm-opt -Oz "$(find dist-newstyle -name agda.wasm -path "*wasm32-wasi*")" -o agda.wasm
    runHook postBuild
  '';
  installPhase = ''
    mkdir $out
    cp agda.wasm $out/agda.wasm
    cp LICENSE $out/LICENSE.agda
  '';
  passthru = { inherit ghcWasm; };
}
