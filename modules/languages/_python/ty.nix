# ty, Astral's Python type checker and language server, built to WebAssembly
# (the framework's docs/plan.md D28): the `ty_wasm` crate of the ruff monorepo at a release tag,
# compiled by crane with a Rust toolchain that has the wasm32 target, then
# bound to JavaScript by wasm-bindgen's command-line tool. Called by
# modules/languages/python.nix with `{ pkgs, inputs, ruffVersion, cp }` (cp: the framework's lib); answers
#
#   ty-wasm   ty_wasm.wasm, the compiler's output
#   ty-glue   ty_wasm.js and ty_wasm_bg.wasm for a classic worker
#             (`--target no-modules`: a script that defines `wasm_bindgen`)
#   ty-notices   the licences of its crates (_crates/notices.nix)
#
# Cargo.lock has no git dependency, so crane vendors every crate from
# crates.io by the checksum the lock file records and nothing else is pinned
# by hand but the source and the tool below. The lock file is a copy of the
# release's own, languages/python/ty.Cargo.lock: crane reads it at evaluation
# time, which it cannot do from a fetched source (D4). A new `ruffVersion'
# takes the new tag's Cargo.lock beside it. The command-line tool must be
# the exact version of the `wasm-bindgen` crate in Cargo.lock; nixpkgs has
# other versions only, so it is built here from its crates.io release.
{
  pkgs,
  inputs,
  ruffVersion,
  cp,
}:
let
  rust = pkgs.extend inputs.rust-overlay.overlays.default;
  # The toolchain ruff pins (rust-toolchain.toml), with the wasm target.
  toolchain = rust.rust-bin.stable."1.100.0".minimal.override {
    targets = [ "wasm32-unknown-unknown" ];
  };
  craneLib = (inputs.crane.mkLib rust).overrideToolchain toolchain;

  src = pkgs.fetchFromGitHub {
    owner = "astral-sh";
    repo = "ruff";
    rev = ruffVersion;
    hash = "sha256-tvpUTdMRRWNxuAxCU0rWIU4Lt67+aazmmacKgnB6xKo=";
  };

  # Cargo.lock: wasm-bindgen 0.2.123.
  wasm-bindgen-cli = pkgs.buildWasmBindgenCli rec {
    src = pkgs.fetchCrate {
      pname = "wasm-bindgen-cli";
      version = "0.2.123";
      hash = "sha256-ymeAEYsr7OnupWYJWjSeVGvq3+s+zxSNkODbzY62rYs=";
    };
    cargoDeps = pkgs.rustPlatform.fetchCargoVendor {
      inherit src;
      inherit (src) pname version;
      hash = "sha256-d7x6gtx5OqEE4MyT6yjYn/qtgjx7GroTpXJewnBV2dU=";
    };
  };

  # Vendored from the lock file kept in this repository (the ruff release's own),
  # not from `src': reading a fetched source at evaluation time would make every
  # evaluation fetch it, and fail for a system whose builder is elsewhere (D4).
  cargoVendorDir = craneLib.vendorCargoDeps { cargoLock = ../../../languages/python/ty.Cargo.lock; };

  ty-wasm = craneLib.mkCargoDerivation {
    pname = "ty_wasm";
    version = ruffVersion;
    inherit src cargoVendorDir;
    cargoArtifacts = null;
    doCheck = false;
    # Without this feature the build script stores the standard library's stubs in the archive that
    # the module holds, and the transfer compresses them with the rest (docs/plan.md L95).
    postPatch = ''
      substituteInPlace crates/ty_wasm/Cargo.toml --replace-fail '"deflate",' ""
    '';
    CARGO_BUILD_RUSTFLAGS = cp.rustRemapFlags { inherit toolchain cargoVendorDir; };
    buildPhaseCargoCommand = "cargo build --release --locked --package ty_wasm --target wasm32-unknown-unknown";
    installPhaseCommand = ''
      mkdir -p $out
      cp target/wasm32-unknown-unknown/release/ty_wasm.wasm $out/
    '';
  };

  ty-glue = pkgs.runCommand "ty-glue-${ruffVersion}" { nativeBuildInputs = [ wasm-bindgen-cli ]; } ''
    wasm-bindgen --target no-modules --no-typescript \
      --remove-name-section --remove-producers-section \
      --out-dir $out ${ty-wasm}/ty_wasm.wasm
  '';

  ty-notices = import ../_crates/notices.nix { inherit pkgs; } {
    name = "ty";
    inherit toolchain;
    program = ty-wasm;
    package = "ty_wasm";
  };
in
{
  inherit
    src
    ty-notices
    ty-wasm
    ty-glue
    wasm-bindgen-cli
    ;
}
