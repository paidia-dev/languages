# GHC's WebAssembly backend at 9.14, from ghc-wasm-meta's package files (the
# input ghc-wasm-meta-haskell): they fetch prebuilt binaries by hash, and are
# called with this flake's nixpkgs.
# Everything the in-browser GHC is made of comes from this one compiler: the
# libraries and interface files of GHC's own boot libraries, the driver, the
# Hackage packages, and the linker's scripts (`dyld.mjs', `prelude.mjs',
# `post-link.mjs' in its library directory), so that they agree by ABI.
{ inputs, pkgs }:
rec {
  ghcWasm = pkgs.callPackage "${inputs.ghc-wasm-meta-haskell}/pkgs/wasm32-wasi-ghc.nix" {
    flavour = "9.14";
    # Its own choice is nixpkgs' newest, an alpha at times, whose npm nixpkgs' hook cannot read.
    nodejs_latest = pkgs.nodejs_26;
  };
  wasiSdk = pkgs.callPackage "${inputs.ghc-wasm-meta-haskell}/pkgs/wasi-sdk.nix" { };
  cabal = pkgs.callPackage "${inputs.ghc-wasm-meta-haskell}/pkgs/cabal.nix" { };
  binaryen = pkgs.callPackage "${inputs.ghc-wasm-meta-haskell}/pkgs/binaryen.nix" { };

  # The linker (GHC's `-shared' step) calls clang and wasm-opt; the Node.js
  # that runs Template Haskell is the compiler wrapper's own.
  nativeBuildInputs = [
    ghcWasm
    wasiSdk
    cabal
    binaryen
  ];
}
