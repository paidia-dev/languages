# The Uiua language package (languages/uiua, docs/plan.md L41): Uiua's own interpreter, compiler
# and formatter, the `uiua' crate, on WebAssembly, the build its own website runs:
#
#   packages.uiua            the package directory: manifest.json, the two workers, the module,
#                            the grammar and the examples, with their licences
#   packages.uiua-wasm       uiua_playground.wasm, languages/uiua/engine built by crane for
#                            wasm32-unknown-unknown, with the list of its crates and their notices
#   packages.uiua-workers    lsp.js and run.js, each with wasm-bindgen's glue, and the module
#   checks.uiua-conformance  the conformance kit: an error, hover, completion of a glyph by its
#                            name, definition, every example
#   checks.uiua-input        the reader's input and arguments, an error's place, also after lines the
#                            reader does not see, `&exit' (languages/uiua/input.check.ts)
#   checks.uiua-tests        a page's tests: the lines that assert, in test blocks or not
#                            (languages/uiua/tests.check.ts, L67)
#   checks.uiua-engine       `cargo test', natively: the editor runs nothing, UTF-16 columns, and
#                            the checked-in grammar is the one the interpreter's list prints
#
# Two workers (the framework's docs/protocol.md §3) on one module:
#   lsp   compiles the document, never runs it: errors and advice, hover from Uiua's own docs,
#         completion that puts the glyph for a name, definitions, and its formatter.
#   run   runs it with no files, sound, network or processes: what it prints, then the stack; and a
#         page's tests of it.
#
# What is pinned and why:
#   - uiua is `=0.19.1' (crates.io, MIT), the newest release (0.20 is in development);
#     Cargo.lock holds every crate by hash.
#   - Its `web' feature, without which it does not compile for a browser, asks for wasm-bindgen
#     `=0.2.108', so the glue is written by that version's command, which nixpkgs keeps.
#   - The compiler is rust-overlay's stable 1.100.1 with the wasm32 target.
#
# Features: `csv', `json5', `compress', `fft' and `ga' (what a program can compute with); not
# `image', `apng', `gif' or `audio' (codecs: docs/plan.md L41), nor any that need a system. The patch
# (_uiua/show-array.patch) gives `&ims' the picture that languages/uiua/engine/src/image.rs draws.
#
# Licences: Uiua is MIT, its crates MIT, Apache-2.0, BSD, Zlib, Unicode-3.0 and alike
# (uiua.THIRD-PARTY-NOTICES.txt names every crate the module links, with its licence and its text). The
# grammar is the package's own.
{
  inputs,
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/uiua;

  # A page's tests (L67).
  tests = import ./_tests.nix;

  runOutput = {
    id = "run";
    title = "Output";
    triggers = [ "run" ];
    takes = [
      "stdin"
      "argv"
    ];
    kinds = [
      "text/x-ansi"
      "text/plain"
      "image/svg+xml"
      "application/vnd.playground.diagnostics+json"
    ];
    timeoutMs = 30000;
  };

  lock = builtins.fromTOML (builtins.readFile (root + "/engine/Cargo.lock"));
  locked = name: (lib.findFirst (p: p.name == name) null lock.package).version;

  mkPackage =
    pkgs:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system}) uiua-notices uiua-workers;
      source = {
        name = "Uiua";
        description = "Uiua ${locked "uiua"} in your browser: array programs in glyphs you type by name, run by Uiua's own interpreter on WebAssembly, with arrays drawn and pictures shown.";
        aliases = [ "ua" ];
        extensions = [ ".ua" ];
        version = locked "uiua";
        grammar = {
          scopeName = "source.uiua";
          path = "uiua.tmLanguage.json";
        };
        editor = {
          comments.line = "#";
          indentUnit = "  ";
        };
        workers = [
          {
            id = "lsp";
            serves = [ "lsp" ];
            variants = [
              {
                runtime = "wasm";
                entry = "lsp.js";
                files = [
                  "lsp.js"
                  "uiua_playground_bg.wasm"
                ];
                policy = "wasm";
              }
            ];
          }
          {
            id = "run";
            serves = [ "outputs" ];
            variants = [
              {
                runtime = "wasm";
                entry = "run.js";
                files = [
                  "run.js"
                  "uiua_playground_bg.wasm"
                ];
                policy = "wasm";
              }
            ];
          }
        ];
        outputs = [
          runOutput
          (tests.output 20000)
        ];
        examples = [
          {
            name = "A stained glass window";
            path = "examples/window.ua";
          }
          {
            name = "Two stones in a pond";
            path = "examples/ripples.ua";
          }
          {
            name = "The Mandelbrot set";
            path = "examples/picture.ua";
          }
          {
            name = "A hundred lockers";
            path = "examples/lockers.ua";
            expected = "examples/lockers.expected";
          }
          {
            name = "Input and arguments";
            path = "examples/input.ua";
            expected = "examples/input.expected";
            stdin = "examples/input.stdin";
          }
          (tests.example "ua")
          {
            name = "Shapes that differ";
            path = "examples/error.ua";
            expected = "examples/error.expected";
            status = "error";
          }
        ];
        license = "(MIT OR Apache-2.0) AND MIT AND Apache-2.0 AND MPL-2.0 AND 0BSD AND Zlib AND Unicode-3.0 AND SunPro AND Apache-2.0 WITH LLVM-exception";
      };
      src = pkgs.runCommand "playground-uiua-files" { } ''
        mkdir -p $out/examples
        cp ${uiua-workers}/* $out/
        cp ${root}/engine/uiua.tmLanguage.json $out/
        cp ${uiua-notices}/* $out/
        cp ${
          (import ./_source.nix { inherit pkgs; }).file {
            module = "modules/languages/uiua.nix";
            crates = uiua-notices;
          }
        } $out/uiua.SOURCE.txt
        cp ${root}/examples/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      id = "uiua";
      inherit src source;
    };
in
{
  flake.engines.uiua = cp.mkEngine "uiua" (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      uiua = mkPackage pkgs;

      toolchain = (inputs.rust-overlay.lib.mkRustBin { } pkgs).stable."1.100.1".minimal.override {
        targets = [ "wasm32-unknown-unknown" ];
      };
      craneLib = (inputs.crane.mkLib pkgs).overrideToolchain toolchain;

      crateSource = lib.fileset.toSource {
        root = root + "/engine";
        fileset = root + "/engine";
      };
      cargoVendorDir = craneLib.vendorCargoDeps {
        src = crateSource;
        overrideVendorCargoPackage =
          p: drv:
          if p.name == "uiua" then
            drv.overrideAttrs (old: {
              patches = (old.patches or [ ]) ++ [ ./_uiua/show-array.patch ];
            })
          else
            drv;
      };

      commonArgs = {
        pname = "uiua-playground";
        version = locked "uiua";
        src = crateSource;
        inherit cargoVendorDir;
        strictDeps = true;
      };
      wasmArgs = commonArgs // {
        doCheck = false;
        CARGO_BUILD_TARGET = "wasm32-unknown-unknown";
        # This variable replaces the rustflags of `.cargo/config.toml', so it repeats them (D74
        # of the framework).
        CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS = "-C link-arg=-zstack-size=16777216 ${
          cp.rustRemapFlags { inherit toolchain cargoVendorDir; }
        }";
      };

      wasm-bindgen = pkgs.wasm-bindgen-cli_0_2_108;
    in
    {
      toolchains.uiua = {
        source = "crate:uiua";
        tag = "*";
      };

      packages = {
        inherit uiua;

        uiua-wasm = craneLib.mkCargoDerivation (
          wasmArgs
          // {
            cargoArtifacts = craneLib.buildDepsOnly wasmArgs;
            buildPhaseCargoCommand = "cargoWithProfile build --lib";
            doInstallCargoArtifacts = false;
            installPhaseCommand = ''
              mkdir $out
              cp target/wasm32-unknown-unknown/release/uiua_playground.wasm $out/
            '';
          }
        );

        uiua-notices = import ./_crates/notices.nix { inherit pkgs; } {
          name = "uiua";
          inherit toolchain;
          program = config.packages.uiua-wasm;
        };

        # The glue must be written by the version of the crate the module was built with.
        uiua-workers = config.npmTask {
          name = "uiua-workers";
          files = [
            (lib.fileset.fileFilter (
              f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name && !lib.hasSuffix ".check.ts" f.name
            ) root)
            ../../languages/ended.ts
            tests.shared
          ];
          nativeBuildInputs = [ wasm-bindgen ];
          script = ''
            [ "$(wasm-bindgen --version)" = "wasm-bindgen ${locked "wasm-bindgen"}" ] || {
              echo "$(wasm-bindgen --version), Cargo.lock has ${locked "wasm-bindgen"}" >&2
              exit 1
            }
            mkdir $TMPDIR/workers
            wasm-bindgen --target no-modules --no-typescript --out-dir $TMPDIR/glue \
              ${config.packages.uiua-wasm}/uiua_playground.wasm
            node languages/uiua/build.ts $TMPDIR/glue/uiua_playground.js $TMPDIR/workers
            cp $TMPDIR/glue/uiua_playground_bg.wasm $TMPDIR/workers/
          '';
          installPhase = "cp -r $TMPDIR/workers $out";
        };
      };

      checks = {
        uiua-conformance = cp.checkLanguage pkgs uiua {
          invalid.text = "F ← (+1\n";
          diagnostic.text = "Mean ← ÷⊃⧻/+\nmaen 1_2\n";
          hover = {
            text = "⇌ 1_2_3\n";
            line = 0;
            character = 0;
            contains = "Reverse the rows of an array";
          };
          completion = {
            text = "reve\n";
            line = 0;
            character = 4;
            label = "reverse ⇌";
          };
          definition = {
            text = "Twice ← ×2\nTwice 4\n";
            line = 1;
            character = 5;
            target = {
              line = 0;
              character = 0;
            };
          };
        };

        uiua-input = config.npmTask {
          name = "uiua-input";
          full = true;
          files = [
            (root + "/input.check.ts")
            (root + "/../late-lines.check.ts")
          ];
          script = "node languages/uiua/input.check.ts ${uiua}";
        };

        uiua-tests = tests.check config {
          id = "uiua";
          package = uiua;
        };

        uiua-engine =
          let
            # Unoptimized: the release profile's link-time optimization takes minutes, the tests none.
            testArgs = commonArgs // {
              CARGO_PROFILE = "dev";
            };
          in
          craneLib.cargoTest (testArgs // { cargoArtifacts = craneLib.buildDepsOnly testArgs; });
      };
    };
}
