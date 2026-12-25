# The egglog language package (languages/egglog, docs/plan.md L41): egglog, Datalog with equality
# saturation, on WebAssembly, as its project's web demo (egraphs-good/egglog-demo) runs it:
#
#   packages.egglog            the package directory: manifest.json, the two workers, the module,
#                              the reference, the grammar and the examples, with their licences
#   packages.egglog-wasm       egglog_playground.wasm, languages/egglog/engine built by crane for
#                              wasm32-unknown-unknown, with the list of its crates and their notices
#   packages.egglog-workers    lsp.js and run.js, each with wasm-bindgen's glue, the module, and
#                              reference.json, egglog's documentation of its commands and
#                              primitives, read from the source of its crates
#   checks.egglog-conformance  the conformance kit: errors, hover, completion, definition, every
#                              example
#   checks.egglog-behaviour    what a run and its e-graph give (languages/egglog/behaviour.check.ts)
#   checks.egglog-tests        `cargo test', natively
#
# Two workers (the framework's docs/protocol.md §3) on one module:
#   lsp   type-checks the document, never runs it: errors and warnings, hover, completion,
#         definitions.
#   run   runs it: the answers and verdicts (`run'), and the e-graph (`graph'), from one run.
#
# What is pinned and why:
#   - egglog and egglog-experimental are `=3.0.0' (crates.io, MIT), the newest release; the second
#     is the project's own extensions, which its demo has too. Cargo.lock holds every crate by
#     hash. The second has a patch (_egglog/until.patch).
#   - The glue is written by the wasm-bindgen of the version in Cargo.lock.
#   - The compiler is rust-overlay's stable 1.100.1 with the wasm32 target.
#
# Features: none, so no command line, allocator or graphviz.
#
# Licences: egglog is MIT; its crates are MIT, Apache-2.0, MPL-2.0 (im-rc and its two), Zlib and
# alike (egglog.crates.txt names every crate the module links, egglog.THIRD-PARTY-NOTICES.txt
# carries their texts). The grammar is the package's own.
{
  inputs,
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/egglog;

  outputs = [
    {
      id = "run";
      title = "Output";
      triggers = [ "run" ];
      kinds = [
        "text/x-ansi"
        "application/vnd.playground.verdicts+json"
        "application/vnd.playground.diagnostics+json"
      ];
      timeoutMs = 30000;
    }
    {
      id = "graph";
      title = "E-graph";
      triggers = [ "run" ];
      kinds = [
        "application/vnd.playground.graph+json"
        "text/plain"
        "text/x-ansi"
        "application/vnd.playground.diagnostics+json"
      ];
      timeoutMs = 30000;
    }
  ];

  lock = builtins.fromTOML (builtins.readFile (root + "/engine/Cargo.lock"));
  locked = name: (lib.findFirst (p: p.name == name) null lock.package).version;

  mkPackage =
    pkgs:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system}) egglog-wasm egglog-workers;
      source = {
        name = "egglog";
        description = "egglog ${locked "egglog"} in your browser: Datalog with equality saturation, run by egglog itself on WebAssembly, with a verdict for each check and the e-graph drawn.";
        aliases = [ "egg" ];
        extensions = [ ".egg" ];
        version = locked "egglog";
        grammar = {
          scopeName = "source.egglog";
          path = "egglog.tmLanguage.json";
        };
        editor = {
          comments.line = ";";
          brackets = [
            [
              "("
              ")"
            ]
          ];
          # `set-insert', `$sum', `bool-=', `<<', `get-size!', `:ruleset'
          wordChars = "-$:!*=<>+/%&|^?";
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
                  "egglog_playground_bg.wasm"
                  "reference.json"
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
                  "egglog_playground_bg.wasm"
                ];
                policy = "wasm";
              }
            ];
          }
        ];
        inherit outputs;
        examples = [
          {
            name = "Equal expressions";
            path = "examples/equality.egg";
            expected = "examples/equality.expected";
          }
          {
            name = "Shortest paths";
            path = "examples/paths.egg";
            expected = "examples/paths.expected";
          }
          {
            name = "A type checker";
            path = "examples/types.egg";
            expected = "examples/types.expected";
          }
          {
            name = "A check that fails";
            path = "examples/error.egg";
            expected = "examples/error.expected";
            status = "error";
          }
        ];
        license = "(MIT OR Apache-2.0) AND MIT AND MPL-2.0";
      };
      src = pkgs.runCommand "playground-egglog-files" { } ''
        mkdir -p $out/examples
        cp ${egglog-workers}/* $out/
        cp ${root}/egglog.tmLanguage.json $out/
        cp ${egglog-wasm}/crates.txt $out/egglog.crates.txt
        cp ${egglog-wasm}/crates.NOTICE.txt $out/egglog.THIRD-PARTY-NOTICES.txt
        cp ${
          (import ./_source.nix { inherit pkgs; }).file {
            module = "modules/languages/egglog.nix";
            parts = [
              {
                name = "Each crate of egglog.crates.txt";
                licence = "its licence there, the MPL-2.0 for bitmaps, im-rc, sized-chunks and colored";
                url = "https://crates.io/crates/<name>/<version>";
              }
            ];
          }
        } $out/egglog.SOURCE.txt
        cp ${root}/examples/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      id = "egglog";
      inherit src source;
    };
in
{
  flake.engines.egglog = cp.mkEngine "egglog" (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      egglog = mkPackage pkgs;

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
          if p.name == "egglog-experimental" then
            drv.overrideAttrs { patches = [ ./_egglog/until.patch ]; }
          else
            drv;
      };

      commonArgs = {
        pname = "egglog-playground";
        version = locked "egglog";
        src = crateSource;
        inherit cargoVendorDir;
        strictDeps = true;
      };
      wasmArgs = commonArgs // {
        doCheck = false;
        CARGO_BUILD_TARGET = "wasm32-unknown-unknown";
        # This variable replaces the rustflags of `.cargo/config.toml', so it repeats them (D74
        # of the framework).
        CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS = "-C link-arg=-zstack-size=8388608 ${
          cp.rustRemapFlags { inherit toolchain cargoVendorDir; }
        }";
      };

      wasm-bindgen = pkgs.wasm-bindgen-cli_0_2_130;
    in
    {
      toolchains.egglog = {
        source = "crate:egglog";
        tag = "*";
      };

      packages = {
        inherit egglog;

        egglog-wasm = craneLib.mkCargoDerivation (
          wasmArgs
          // {
            cargoArtifacts = craneLib.buildDepsOnly wasmArgs;
            nativeBuildInputs = [ pkgs.jq ];
            buildPhaseCargoCommand = "cargoWithProfile build --lib";
            doInstallCargoArtifacts = false;
            installPhaseCommand = ''
              mkdir $out
              cp target/wasm32-unknown-unknown/release/egglog_playground.wasm $out/
              cargo metadata --format-version 1 --locked --offline \
                --filter-platform wasm32-unknown-unknown > metadata.json
              # Every crate the module links, with its licence, then their texts (_crates/notices.sh).
              jq -r '. as $m | ($m.resolve.nodes | map(.id)) as $ids
                | $m.packages | map(select(.id as $i | $ids | index($i)))
                | sort_by(.name, .version) | .[]
                | "\(.name) \(.version) \(.license // "unknown")"' metadata.json > $out/crates.txt
              bash ${./_crates/notices.sh} metadata.json \
                ${pkgs.spdx-license-list-data.text}/text > $out/crates.NOTICE.txt
            '';
          }
        );

        # The glue must be written by the version of the crate the module was built with.
        egglog-workers = config.npmTask {
          name = "egglog-workers";
          files = [
            (lib.fileset.fileFilter (
              f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name && !lib.hasSuffix ".check.ts" f.name
            ) root)
          ];
          nativeBuildInputs = [ wasm-bindgen ];
          script = ''
            [ "$(wasm-bindgen --version)" = "wasm-bindgen ${locked "wasm-bindgen"}" ] || {
              echo "$(wasm-bindgen --version), Cargo.lock has ${locked "wasm-bindgen"}" >&2
              exit 1
            }
            mkdir $TMPDIR/workers
            wasm-bindgen --target no-modules --no-typescript --out-dir $TMPDIR/glue \
              ${config.packages.egglog-wasm}/egglog_playground.wasm
            node languages/egglog/build.ts $TMPDIR/glue/egglog_playground.js ${locked "egglog"} \
              $TMPDIR/workers
            # The vendored crates are in one directory for each registry.
            source=$(dirname ${cargoVendorDir}/*/egglog-${locked "egglog"})
            node languages/egglog/reference.ts $source/egglog-${locked "egglog"} \
              $source/egglog-ast-${locked "egglog-ast"} \
              $source/egglog-experimental-${locked "egglog-experimental"} \
              $TMPDIR/workers/reference.json
            cp $TMPDIR/glue/egglog_playground_bg.wasm $TMPDIR/workers/
          '';
          installPhase = "cp -r $TMPDIR/workers $out";
        };
      };

      checks = {
        egglog-conformance = cp.checkLanguage pkgs egglog {
          invalid.text = "(relation edge (i64 i64)\n";
          diagnostic.text = "(datatype Math (Num i64))\n(rewrite (Nun x) (Num x))\n";
          hover = {
            text = "(datatype Math (Num i64) (Add Math Math))\n(Add (Num 1) (Num 2))\n";
            line = 1;
            character = 2;
            contains = "(Add Math Math) -> Math";
          };
          completion = {
            text = "(set-ins\n";
            line = 0;
            character = 8;
            label = "set-insert";
          };
          definition = {
            text = "(relation edge (i64 i64))\n(edge 1 2)\n";
            line = 1;
            character = 3;
            target = {
              line = 0;
              character = 10;
            };
          };
        };

        egglog-behaviour = config.npmTask {
          name = "egglog-behaviour";
          full = true;
          files = [
            (root + "/behaviour.check.ts")
            (root + "/../late-lines.check.ts")
          ];
          # egglog's own programs are in its crate's tests.
          script = ''
            tests=$(echo ${cargoVendorDir}/*/egglog-${locked "egglog"}/tests)
            node languages/egglog/behaviour.check.ts ${egglog} $tests/web-demo/math.egg
          '';
        };

        egglog-tests =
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
