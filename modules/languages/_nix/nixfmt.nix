# nixfmt for WebAssembly: `nixfmt.wasm', the library of the release that nixpkgs has, behind a small
# `Main' of ours (languages/nix/formatter), built by GHC's own WebAssembly backend (ghc-wasm-meta's
# GHC 9.12) as a reactor. No patch. It needs WASI alone: no JavaScript of GHC's.
#
# The build:
#   - The Hackage packages (hackage.nix) are fetched by hash, each with the .cabal revision cabal's
#     index had, and built as local packages with no package index (`active-repositories: :none').
#     The `allow-newer' and `installed' constraints are ghc-wasm-meta's (its cabal.project.local).
#     Programs, tests and benchmarks are cut from the .cabal files, so that cabal does not look for
#     their dependencies.
#
# To move to a newer nixfmt: redo the solve outside the sandbox: a directory with the cut source,
# languages/nix/formatter as `main' and a cabal.project as below with an `index-state', then `cabal
# update' and `cabal build --dry-run exe:nixfmt-playground' with the compiler's flags below. Write
# hackage.nix from dist-newstyle/cache/plan.json: each `repo-tar' package the library depends on, its
# tarball's hash, and the latest .cabal revision at the index-state (Hackage's `/package/<p>/revisions/').
{
  inputs,
  lib,
  pkgs,
}:
let
  inherit (pkgs.nixfmt) version src;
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
  pname = "nixfmt-wasm";
  inherit version;
  dontUnpack = true;
  nativeBuildInputs = [
    ghcWasm
    cabal
    binaryen
  ];
  buildPhase = ''
    runHook preBuild
    # Keep a .cabal file's stanzas but those of programs, tests and benchmarks. Hackage's revisions
    # end their lines as Windows does.
    library() {
      awk '{ sub(/\r$/, "") } /^[A-Za-z]/ { keep = !/^(executable|test-suite|benchmark) / } keep' $1 > cut.cabal
      mv cut.cabal $1
    }
    mkdir deps
    ${unpack}
    cp -r ${src} nixfmt
    cp -r ${../../../languages/nix/formatter} main
    chmod -R u+w nixfmt main
    for f in nixfmt/nixfmt.cabal deps/*/*.cabal; do library $f; done
    {
      echo "packages: nixfmt main deps/*/"
      echo "active-repositories: :none"
      printf '%s\n' "tests: False" "benchmarks: False"
      cat ${inputs.ghc-wasm-meta}/cabal.project.local
    } > cabal.project
    export HOME=$TMPDIR CABAL_DIR=$TMPDIR/cabal
    mkdir -p $CABAL_DIR
    echo "jobs: $NIX_BUILD_CORES" > $CABAL_DIR/config
    cabal build exe:nixfmt-playground \
      --with-compiler=wasm32-wasi-ghc --with-hc-pkg=wasm32-wasi-ghc-pkg \
      --with-hsc2hs=wasm32-wasi-hsc2hs
    wasm-opt -Oz --strip-debug "$(find dist-newstyle -name nixfmt-playground.wasm -path '*wasm32-wasi*')" \
      -o nixfmt.wasm
    runHook postBuild
  '';
  installPhase = ''
    runHook preInstall
    mkdir $out
    cp nixfmt.wasm $out/
    cp nixfmt/LICENSE $out/nixfmt.LICENSE
    runHook postInstall
  '';
  # The texts of what it holds, apart from the build.
  passthru.licences = import ../_haskell-licences.nix {
    inherit pkgs ghcWasm;
    name = "nixfmt";
    hackage = import ./hackage.nix;
  };
}
