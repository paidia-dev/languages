# GHC's WebAssembly backend and what Koka's build needs around it, shared by
# compiler.nix and lsp.nix. The package files of ghc-wasm-meta fetch prebuilt
# binaries by hash; they are called with this flake's nixpkgs.
{
  inputs,
  lib,
  pkgs,
}:
rec {
  ghcWasm = pkgs.callPackage "${inputs.ghc-wasm-meta}/pkgs/wasm32-wasi-ghc.nix" {
    flavour = "9.12";
    # Its own default, `nodejs_latest', may be an alpha, whose npm nixpkgs' hooks cannot read.
    nodejs_latest = pkgs.nodejs_26;
  };
  cabal = pkgs.callPackage "${inputs.ghc-wasm-meta}/pkgs/cabal.nix" { };
  binaryen = pkgs.callPackage "${inputs.ghc-wasm-meta}/pkgs/binaryen.nix" { };

  nativeBuildInputs = [
    ghcWasm
    cabal
    binaryen
    # koka.cabal's `build-tools: alex' would make cabal build alex from
    # Hackage; the stanza is cut and alex comes from nixpkgs.
    pkgs.alex
  ];

  version = "3.3.0-dev-${builtins.substring 0 7 inputs.koka-dev.rev}";

  # Keep a .cabal file's stanzas but those whose header line matches $1.
  cut = ''
    cut() {
      awk -v drop="$1" '/^[a-z]/ { keep = !($0 ~ drop) } keep' "$2" > "$2.new"
      mv "$2.new" "$2"
    }
  '';

  # The Hackage tarballs (and revised .cabal files) of an attribute set like
  # hackage.nix's, unpacked as `deps/<name>-<version>/'.
  unpack =
    packages:
    lib.concatStringsSep "\n" (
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
      ) packages
    );
}
