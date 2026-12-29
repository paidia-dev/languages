# Harper, a grammar checker for English, on WebAssembly: its own crate `harper-wasm', compiled from the
# release's source.
#
#   import ./_english/harper.nix { inherit pkgs inputs cp version; }  ->  {
#     harper-wasm      harper_wasm.wasm
#     harper-glue      harper_wasm.js, wasm-bindgen's glue for a classic script, and the module
#                      harper_wasm_bg.wasm
#     harper-notices   the licences of its crates (_crates/notices.nix)
#     licence          Harper's own
#   }
#
# Why it is not the build that npm has (harper.js): that one holds models trained on texts of which some
# may not be used commercially (UD_English-GUM, CC BY-NC-SA 4.0), and the project has not said under what
# terms the models stand. brill.rs stands in for the crate that has them (docs/plan.md L107).
#
# Left out by a feature: the thesaurus, the ranking of suggestions by the words around, and Typst.
{
  pkgs,
  inputs,
  cp,
  version,
}:
let
  toolchain = (inputs.rust-overlay.lib.mkRustBin { } pkgs).stable."1.100.1".minimal.override {
    targets = [ "wasm32-unknown-unknown" ];
  };
  craneLib = (inputs.crane.mkLib pkgs).overrideToolchain toolchain;

  src = pkgs.fetchFromGitHub {
    owner = "Automattic";
    repo = "harper";
    rev = "v${version}";
    hash = "sha256-yO1WKsLbg9OjiOa3frv0LTJCDKeY34O/90UEHGjqmBI=";
  };

  # Vendored from the lock file kept in this repository (the release's own), not from `src': reading a
  # fetched source at evaluation time would make every evaluation fetch it.
  cargoVendorDir = craneLib.vendorCargoDeps {
    cargoLock = ../../../languages/english/harper.Cargo.lock;
  };

  # The glue must be written by the version of the crate in that lock file.
  wasm-bindgen = pkgs.wasm-bindgen-cli_0_2_129;

  harper-wasm = craneLib.mkCargoDerivation {
    pname = "harper_wasm";
    inherit version src cargoVendorDir;
    cargoArtifacts = null;
    doCheck = false;
    # harper-stats asks for harper-core with its default features, and so for the thesaurus.
    postPatch = ''
      cmp Cargo.lock ${../../../languages/english/harper.Cargo.lock}
      rm -r harper-brill/trained_* harper-brill/finished_chunker
      cp ${./brill.rs} harper-brill/src/lib.rs
      substituteInPlace harper-stats/Cargo.toml \
        --replace-fail 'features = ["concurrent"]' 'default-features = false, features = ["concurrent"]'
    '';
    CARGO_BUILD_RUSTFLAGS = cp.rustRemapFlags { inherit toolchain cargoVendorDir; };
    buildPhaseCargoCommand = ''
      cargo build --release --locked --package harper-wasm --no-default-features \
        --target wasm32-unknown-unknown
    '';
    installPhaseCommand = ''
      mkdir $out
      cp target/wasm32-unknown-unknown/release/harper_wasm.wasm $out/
    '';
  };
in
{
  inherit harper-wasm;

  harper-glue = pkgs.runCommand "harper-glue-${version}" { nativeBuildInputs = [ wasm-bindgen ]; } ''
    wasm-bindgen --target no-modules --no-typescript \
      --remove-name-section --remove-producers-section \
      --out-dir $out ${harper-wasm}/harper_wasm.wasm
  '';

  harper-notices = import ../_crates/notices.nix { inherit pkgs; } {
    name = "harper";
    inherit toolchain;
    program = harper-wasm;
    package = "harper-wasm";
  };

  licence = "${src}/LICENSE";
}
