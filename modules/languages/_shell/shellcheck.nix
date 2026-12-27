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
  '';
  # The texts of what it holds, apart from the build.
  passthru.licences = import ../_haskell-licences.nix {
    inherit pkgs ghcWasm;
    name = "shellcheck";
    hackage = import ./hackage.nix;
  };
}
