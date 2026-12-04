# The Rust language package (languages/rust, the framework's docs/plan.md D31): rust-analyzer in
# the browser, for one `main.rs`. Check only: diagnostics, hover, completion, and
# a macro expansion at the cursor. There is no Run: rustc needs threads in every
# browser build there is (D21).
#
#   engines.rust pkgs { id ? ; name ? ; aliases ? }
#       The package directory built by `lib.mkLanguage'.
#   packages.rust
#       That.
#   packages.rust-analysis
#       rust_analysis.wasm, rust-analyzer's `ra_ap_*' crates (from crates.io, at
#       the versions of Cargo.lock) behind languages/rust/analyzer, built by
#       crane for wasm32-unknown-unknown, with the list of its crates.
#   packages.rust-glue
#       That, run through wasm-bindgen (`--target no-modules'):
#       rust_analysis.js and rust_analysis_bg.wasm.
#   packages.rust-sysroot
#       sysroot.json: the sources of core, alloc, std and the crates beside them,
#       from the toolchain's `rust-src', and hashbrown's.
#   packages.rust-worker, packages.rust-grammar
#       server.js (the glue and the language server in one classic script) and
#       Shiki's Rust grammar with its licence.
#   checks.rust-conformance
#       The conformance kit: a type error, hover, completion, every example.
#   checks.rust-examples
#       The examples again, with a macro expanded.
#   checks.rust-wasm-bindgen
#       wasm-bindgen-cli, which writes the glue, is the version Cargo.lock
#       records for the library the glue talks to.
#
# How it works (languages/rust/analyzer/src/lib.rs): rust-analyzer's analysis host
# holds a fixed crate graph, as the ink! playground's does: the document is the
# root of a crate `main' that depends on `std', `core' and `alloc', which are the
# standard library's own sources, loaded into the analysis from sysroot.json.
# Nothing reads a file system, calls rustc or runs cargo; the diagnostics are
# rust-analyzer's own. Proc macros and build scripts never run (the analysis has no
# proc-macro server); only declarative macros expand, within rust-analyzer's limits.
#
# What is pinned and why:
#   - The compiler is rust-overlay's stable 1.100.1 with the wasm32 target and
#     `rust-src'. Both the build and the standard library's sources come from
#     it, so they cannot drift apart.
#   - rust-analyzer is `ra_ap_*' 0.0.358, the crates.io releases of its library
#     crates. Cargo.lock holds every crate by hash (crane fetches them by it).
#     Two crates are pinned below what `cargo update' picks, because rust-analyzer
#     is built against them: salsa 0.28.5 (0.28.7 changed the macro
#     signatures) and unicode-properties 0.1.4 (its Unicode version must equal
#     unicode-ident's).
#   - wasm-bindgen is `=0.2.130', the version nixpkgs' wasm-bindgen-cli has;
#     rust-wasm-bindgen fails the build if they ever differ.
#   - hashbrown 0.17.1 is std's own dependency, which `rust-src' leaves out. Without
#     it the type parameters of `HashMap' have no variance (their field's type
#     does not resolve), so inference through them fails. Fetched by the hash
#     in the standard library's own Cargo.lock; a build fails if that lock
#     moves to another version.
#
# One patch to a crate from crates.io (ra_ap_paths.patch): on
# wasm32-unknown-unknown std's `Path::is_absolute' is false for every path, and
# rust-analyzer asserts absolute paths. It runs through crane's
# `overrideVendorCargoPackage'.
#
# Also in languages/rust/analyzer: `.cargo/config.toml' sets `--cfg
# no_salsa_async_drops' (rust-analyzer's own switch for a target with no threads),
# and AnalysisHost::apply_change is bypassed because it reads the clock.
#
# Left out of the standard library's sources: core_arch, portable-simd and
# backtrace (outside the crates' own trees; they are most of the size and of the
# first analysis' time), and tests. `core::arch' is then empty.
#
# Licences: rust-analyzer, wasm-bindgen, hashbrown and the standard library are
# MIT OR Apache-2.0; the crates' list (crates.txt) names every crate the module
# links, all of them MIT, Apache-2.0, Unicode-3.0, Zlib, Unlicense or alike, and
# rust_analysis.THIRD-PARTY-NOTICES.txt carries their licence and copyright texts
# (_crates/notices.sh). The grammar is Shiki's (MIT).
{
  inputs,
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/rust;
  analyzer = root + "/analyzer";

  toolchainVersion = "1.100.1";
  hashbrownVersion = "0.17.1";
  hashbrownHash = "sha256-7VkJtuiaLbRFblTNX2c3kdfspnMiArvyqcxQT+L5uEo=";

  # What the manifest says, without hashes and sizes.
  source = {
    name = "Rust";
    version = toolchainVersion;
    description = "Rust, checked by rust-analyzer in your browser: diagnostics, hover, completion and macro expansion, against the standard library's own sources. There is nothing to run.";
    aliases = [ "rs" ];
    extensions = [ ".rs" ];
    grammar = {
      scopeName = "source.rust";
      path = "rust.tmLanguage.json";
    };
    editor = {
      comments = {
        line = "//";
        block = [
          "/*"
          "*/"
        ];
      };
      brackets = [
        [
          "{"
          "}"
        ]
        [
          "["
          "]"
        ]
        [
          "("
          ")"
        ]
      ];
      indentUnit = "    ";
    };
    workers = [
      {
        id = "server";
        serves = [
          "lsp"
          "outputs"
        ];
        variants = [
          {
            runtime = "wasm";
            entry = "server.js";
            files = [
              "server.js"
              "rust_analysis_bg.wasm"
              "sysroot.json"
            ];
            policy = "wasm";
          }
        ];
      }
    ];
    outputs = [
      {
        id = "expand";
        title = "Expand macro";
        triggers = [ "demand" ];
        needs = "position";
        kinds = [
          "application/vnd.playground.code+json"
          "text/plain"
          "application/vnd.playground.diagnostics+json"
        ];
        timeoutMs = 20000;
      }
    ];
    examples = [
      {
        name = "A struct and a trait";
        path = "examples/shapes.rs";
      }
      {
        name = "A macro";
        path = "examples/macros.rs";
      }
      {
        name = "A type error";
        path = "examples/type-error.rs";
      }
    ];
    # The package's own code; rust-analyzer, wasm-bindgen, hashbrown and the
    # standard library's sources (MIT OR Apache-2.0); the grammar (MIT).
    license = "GPL-3.0-or-later AND MIT AND Apache-2.0 AND Unicode-3.0 AND Zlib";
  };

  mkRustEngine =
    pkgs: _args:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system})
        rust-analysis
        rust-glue
        rust-sysroot
        rust-worker
        rust-grammar
        ;
      src = pkgs.runCommand "playground-rust-files" { } ''
        mkdir -p $out/examples
        cp ${rust-worker}/server.js $out/
        cp ${rust-glue}/rust_analysis_bg.wasm $out/
        cp ${rust-sysroot}/sysroot.json $out/
        cp ${rust-sysroot}/LICENSE-MIT $out/rust.LICENSE-MIT
        cp ${rust-sysroot}/LICENSE-APACHE $out/rust.LICENSE-APACHE
        cp ${rust-analysis}/crates.txt $out/rust_analysis.crates.txt
        cp ${rust-analysis}/crates.NOTICE.txt $out/rust_analysis.THIRD-PARTY-NOTICES.txt
        cp ${rust-grammar}/rust.tmLanguage.json $out/
        cp ${rust-grammar}/rust.tmLanguage.LICENSE $out/
        cp ${root}/examples/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      id = "rust";
      inherit src source;
    };
in
{
  # What flakeModules.default calls for `playgrounds.languages.rust' (modules/playgrounds.nix).
  flake.engines.rust = cp.mkEngine "rust" mkRustEngine;

  perSystem =
    {
      config,
      pkgs,
      ...
    }:
    let
      rust = mkRustEngine pkgs { };

      rustBin = inputs.rust-overlay.lib.mkRustBin { } pkgs;
      toolchain = rustBin.stable.${toolchainVersion}.minimal.override {
        targets = [ "wasm32-unknown-unknown" ];
        extensions = [ "rust-src" ];
      };
      craneLib = (inputs.crane.mkLib pkgs).overrideToolchain toolchain;

      crateSource = lib.fileset.toSource {
        root = analyzer;
        fileset = lib.fileset.unions [
          (analyzer + "/Cargo.toml")
          (analyzer + "/Cargo.lock")
          (analyzer + "/.cargo")
          (analyzer + "/src")
        ];
      };

      # rust-analyzer asserts absolute paths; std's `is_absolute' is false for
      # every path on this target (ra_ap_paths.patch).
      cargoVendorDir = craneLib.vendorCargoDeps {
        src = crateSource;
        overrideVendorCargoPackage =
          p: drv:
          if p.name == "ra_ap_paths" then
            drv.overrideAttrs (_: {
              patches = [ (root + "/ra_ap_paths.patch") ];
            })
          else
            drv;
      };

      commonArgs = {
        pname = "rust-analysis";
        version = "0.1.0";
        src = crateSource;
        inherit cargoVendorDir;
        strictDeps = true;
        doCheck = false;
        CARGO_BUILD_TARGET = "wasm32-unknown-unknown";
        # `.cargo/config.toml' sets the target's rustflags, which `CARGO_BUILD_RUSTFLAGS' would not
        # override: this variable replaces them, so it repeats them (D74 of the framework).
        CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS = "--cfg no_salsa_async_drops ${
          cp.rustRemapFlags { inherit toolchain cargoVendorDir; }
        }";
      };
      cargoArtifacts = craneLib.buildDepsOnly commonArgs;

      lockedBindgen =
        let
          lock = builtins.fromTOML (builtins.readFile (analyzer + "/Cargo.lock"));
        in
        (lib.findFirst (p: p.name == "wasm-bindgen") null lock.package).version;

      sysrootLibrary = "${toolchain}/lib/rustlib/src/rust/library";
      hashbrown = pkgs.fetchurl {
        url = "https://static.crates.io/crates/hashbrown/hashbrown-${hashbrownVersion}.crate";
        hash = hashbrownHash;
      };
    in
    {
      packages = {
        inherit rust;

        rust-analysis = craneLib.mkCargoDerivation (
          commonArgs
          // {
            inherit cargoArtifacts;
            nativeBuildInputs = [ pkgs.jq ];
            buildPhaseCargoCommand = "cargoWithProfile build --lib";
            doInstallCargoArtifacts = false;
            installPhaseCommand = ''
              mkdir $out
              cp target/wasm32-unknown-unknown/release/rust_analysis.wasm $out/
              # Every crate the module links, with its licence.
              cargo metadata --format-version 1 --locked --offline \
                --filter-platform wasm32-unknown-unknown |
                jq -r '. as $m | ($m.resolve.nodes | map(.id)) as $ids
                  | $m.packages | map(select(.id as $i | $ids | index($i)))
                  | sort_by(.name, .version) | .[]
                  | "\(.name) \(.version) \(.license // "unknown")"' > $out/crates.txt
              # Their licence and copyright texts (_crates/notices.sh).
              cargo metadata --format-version 1 --locked --offline \
                --filter-platform wasm32-unknown-unknown > metadata.json
              bash ${./_crates/notices.sh} metadata.json \
                ${pkgs.spdx-license-list-data.text}/text > $out/crates.NOTICE.txt
            '';
          }
        );

        # wasm-bindgen writes the glue. It must be the version of the crate the
        # module was built with. Its warning that the module has no
        # `target_features' section is about `strip = true' in Cargo.toml, and
        # harmless: wasm-opt would shrink the module by 10% and grow what is
        # downloaded by as much (brotli does better on the unoptimised one).
        rust-glue = pkgs.runCommand "rust-glue" { nativeBuildInputs = [ pkgs.wasm-bindgen-cli ]; } ''
          [ "$(wasm-bindgen --version)" = "wasm-bindgen ${lockedBindgen}" ] || {
            echo "wasm-bindgen-cli is $(wasm-bindgen --version), Cargo.lock has ${lockedBindgen}" >&2
            exit 1
          }
          mkdir work $out
          wasm-bindgen --target no-modules --no-typescript --out-dir work \
            ${config.packages.rust-analysis}/rust_analysis.wasm
          cp work/rust_analysis.js work/rust_analysis_bg.wasm $out/
        '';

        rust-sysroot =
          pkgs.runCommand "rust-sysroot"
            {
              nativeBuildInputs = [ config.nodejs ];
              tools = lib.fileset.toSource {
                root = ../..;
                fileset = root + "/sysroot.ts";
              };
            }
            ''
              mkdir -p $out hashbrown
              tar xzf ${hashbrown} --strip-components=1 -C hashbrown
              # The crate rust-src leaves out must be the one std asks for.
              grep -A1 '^name = "hashbrown"$' ${sysrootLibrary}/Cargo.lock | grep -q 'version = "${hashbrownVersion}"' || {
                echo "std wants another hashbrown than ${hashbrownVersion}: update modules/languages/rust.nix" >&2
                exit 1
              }
              node $tools/languages/rust/sysroot.ts ${sysrootLibrary} hashbrown $out/sysroot.json
              cp hashbrown/LICENSE-MIT hashbrown/LICENSE-APACHE $out/
            '';

        rust-worker = config.npmTask {
          name = "rust-worker";
          files = [
            (root + "/build.ts")
            (root + "/server.ts")
          ];
          script = ''
            mkdir -p $TMPDIR/worker
            node languages/rust/build.ts $TMPDIR/worker ${config.packages.rust-glue}/rust_analysis.js
          '';
          installPhase = "cp -r $TMPDIR/worker $out";
        };

        rust-grammar = config.npmTask {
          name = "rust-grammar";
          sources = config.fileSets.npm;
          files = [ (root + "/grammar.ts") ];
          script = "node languages/rust/grammar.ts $TMPDIR/grammar";
          installPhase = "cp -r $TMPDIR/grammar $out";
        };
      };

      checks = {
        rust-conformance = cp.checkLanguage pkgs rust {
          diagnostic.text = "fn main() {\n    let x: i32 = \"one\";\n}\n";
          hover = {
            text = "fn main() {\n    let v = vec![1, 2, 3];\n}\n";
            line = 1;
            character = 9;
            contains = "Vec<i32";
          };
          completion = {
            text = "fn main() {\n    let v = vec![1, 2, 3];\n    v.ite\n}\n";
            line = 2;
            character = 9;
            label = "iter";
          };
        };

        rust-examples = config.npmTask {
          name = "rust-examples";
          full = true;
          files = [
            (root + "/check.ts")
            (root + "/examples")
          ];
          script = "node languages/rust/check.ts ${rust} languages/rust/examples";
        };

        rust-wasm-bindgen =
          pkgs.runCommand "check-rust-wasm-bindgen" { nativeBuildInputs = [ pkgs.wasm-bindgen-cli ]; }
            ''
              [ "$(wasm-bindgen --version)" = "wasm-bindgen ${lockedBindgen}" ] || {
                echo "wasm-bindgen-cli is $(wasm-bindgen --version), Cargo.lock has ${lockedBindgen}" >&2
                exit 1
              }
              grep -q '^wasm-bindgen = "=${lockedBindgen}"$' ${analyzer}/Cargo.toml
              touch $out
            '';
      };
    };
}
