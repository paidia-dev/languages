# The WebAssembly text package (languages/wat, docs/plan.md L35): the Bytecode Alliance's
# wasm-tools in WebAssembly, which parse and validate the text as the reader types, and the
# browser's own engine, which runs the module.
#
#   engines.wat pkgs { id ? ; name ? ; aliases ? }
#       The package directory built by `lib.mkLanguage'.
#   packages.wat
#       That.
#   packages.wat-compiler
#       wat_playground.wasm and crates.txt: languages/wat/compiler (a crate of this
#       repository) on wasm-tools' `wast', `wasmparser' and `wasmprinter', built by crane
#       for wasm32-unknown-unknown, with the list of every crate it links and its licence.
#   packages.wat-glue
#       That, run through wasm-bindgen (`--target no-modules'): wat_playground.js and
#       wat_playground_bg.wasm.
#   packages.wat-instructions
#       instructions.json: every instruction with its type, opcode and edition, read from
#       the standard's own index (languages/wat/spec-index.ts), and a line on each
#       (summaries.ts), for hover and completion.
#   packages.wat-workers
#       lsp.js and run.js: the glue and a worker each, one classic script.
#   checks.wat-conformance
#       The conformance kit: a type error, hover, completion, a definition, every example.
#   checks.wat-examples
#       The examples again, as the kit does not count them separately.
#   checks.wat-behaviour
#       What the kit does not ask (languages/wat/check.ts): what a run calls and shows, its
#       imports, traps and their places, the listing, and the editor's answers.
#   checks.wat-compiler-tests
#       The crate's own tests, on the build machine.
#   checks.wat-wasm-bindgen
#       wasm-bindgen-cli, which writes the glue, is the version Cargo.lock records.
#
# What is pinned and why:
#   - wasm-tools 1.264.0 (`wast' 264.0.0, `wasmparser' and `wasmprinter' 0.264.0, exact in
#     Cargo.toml), from crates.io by Cargo.lock. Its project builds these crates for
#     WebAssembly itself, for its own playground.
#   - The compiler is rust-overlay's stable 1.100.1 with the wasm32 target, as the other
#     Rust packages.
#   - The standard's sources at the tag `wg-3.0', WebAssembly 3.0: the two files the table
#     is read from and their licence, each by its hash.
#
# Licences: wasm-tools are Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT; the crates'
# list names every crate the module links. The instructions' types and opcodes come from the
# standard, under the W3C Software and Document licence; the lines on them are this
# package's, and so is the grammar.
{
  inputs,
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/wat;
  compiler = root + "/compiler";

  toolsVersion = "1.264.0";
  toolchainVersion = "1.100.1";
  specTag = "wg-3.0";

  compilerFiles = [ "wat_playground_bg.wasm" ];

  outputs = [
    {
      id = "run";
      title = "Output";
      triggers = [ "run" ];
      kinds = [
        "text/x-ansi"
        "application/vnd.playground.table+json"
        "application/vnd.playground.diagnostics+json"
      ];
      timeoutMs = 10000;
      takes = [ "argv" ];
    }
    {
      id = "binary";
      title = "Binary";
      triggers = [ "change" ];
      kinds = [
        "application/vnd.playground.code+json"
        "application/vnd.playground.diagnostics+json"
      ];
    }
  ];

  # What the manifest says, without hashes and sizes.
  source = {
    name = "WebAssembly";
    version = "3.0";
    description = "WebAssembly's text format, parsed and checked by wasm-tools ${toolsVersion} and run by your browser's own engine. A run calls main, else _start, else every exported function that takes no arguments, and shows the results; give a call as the arguments, such as fib 10. A module can import \"console\" \"log\", which prints its arguments, and \"console\" \"write\", which prints text from the exported memory by its offset and length.";
    aliases = [
      "wasm"
      "webassembly"
    ];
    extensions = [ ".wat" ];
    grammar = {
      scopeName = "source.wat";
      path = "wat.tmLanguage.json";
    };
    editor = {
      comments = {
        line = ";;";
        block = [
          "(;"
          ";)"
        ];
      };
      brackets = [
        [
          "("
          ")"
        ]
      ];
      indentUnit = "  ";
      wordChars = "$.";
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
              "instructions.json"
            ]
            ++ compilerFiles;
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
              "config.json"
            ]
            ++ compilerFiles;
            policy = "wasm";
          }
        ];
      }
    ];
    inherit outputs;
    examples =
      map
        (
          e:
          {
            inherit (e) name;
            path = "examples/${e.file}.wat";
            expected = "examples/${e.file}.expected";
          }
          // lib.optionalAttrs (e ? status) { inherit (e) status; }
          // lib.optionalAttrs (e ? outputs) {
            expectedOutputs = lib.genAttrs e.outputs (id: "examples/${e.file}.${id}.expected");
          }
        )
        [
          {
            name = "Hello, world";
            file = "hello";
            outputs = [ "binary" ];
          }
          {
            name = "Factorial, folded and flat";
            # The site shows the argument field on `input.*' (docs/plan.md L15).
            file = "input";
            outputs = [ "run" ];
          }
          {
            name = "Structs and a tail call";
            file = "structs";
            outputs = [ "run" ];
          }
          {
            name = "A trap";
            file = "trap";
            status = "error";
          }
          {
            name = "Two type errors";
            file = "type-error";
            status = "error";
          }
        ];
    # The package's own code; the crates the module links (wat.crates.txt, their texts in
    # wat.THIRD-PARTY-NOTICES.txt), each under MIT but unicode-ident's tables; the
    # standard's data (spec.LICENSE.txt).
    license = "(MIT OR Apache-2.0) AND MIT AND Unicode-3.0 AND W3C-20150513";
  };

  mkWatEngine =
    pkgs: _args:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system})
        wat-compiler
        wat-glue
        wat-instructions
        wat-workers
        ;
      src = pkgs.runCommand "playground-wat-files" { } ''
        mkdir -p $out/examples
        cp ${wat-workers}/{lsp,run}.js $out/
        cp ${wat-glue}/wat_playground_bg.wasm $out/
        cp ${wat-instructions}/instructions.json $out/
        cp ${wat-instructions}/LICENSE $out/spec.LICENSE.txt
        cp ${pkgs.writeText "wat-config.json" (builtins.toJSON { inherit outputs; })} $out/config.json
        cp ${wat-compiler}/crates.txt $out/wat.crates.txt
        cp ${wat-compiler}/crates.NOTICE.txt $out/wat.THIRD-PARTY-NOTICES.txt
        cp ${root}/wat.tmLanguage.json $out/
        cp ${root}/examples/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      id = "wat";
      inherit src source;
    };
in
{
  # What flakeModules.default calls for `paidia.languages.wat'.
  flake.engines.wat = cp.mkEngine "wat" mkWatEngine;

  perSystem =
    {
      config,
      pkgs,
      ...
    }:
    let
      wat = mkWatEngine pkgs { };

      toolchain =
        (inputs.rust-overlay.lib.mkRustBin { } pkgs).stable.${toolchainVersion}.minimal.override
          {
            targets = [ "wasm32-unknown-unknown" ];
          };
      craneLib = (inputs.crane.mkLib pkgs).overrideToolchain toolchain;

      crate = {
        pname = "wat-playground";
        version = "0.1.0";
        src = lib.fileset.toSource {
          root = compiler;
          fileset = lib.fileset.unions [
            (compiler + "/Cargo.toml")
            (compiler + "/Cargo.lock")
            (compiler + "/src")
          ];
        };
        cargoVendorDir = craneLib.vendorCargoDeps { cargoLock = compiler + "/Cargo.lock"; };
        cargoArtifacts = null;
        strictDeps = true;
        doInstallCargoArtifacts = false;
      };

      specFile =
        path: hash:
        pkgs.fetchurl {
          url = "https://raw.githubusercontent.com/WebAssembly/spec/${specTag}/document/core/${path}";
          inherit hash;
        };
      specIndex = specFile "appendix/index-instructions.py" "sha256-HA1WhKskKpuXZ58gBZyw3YnPO6vuY1OKy7nLHfzQBoQ=";
      specMacros = specFile "util/macros.def" "sha256-bU+x8nBDCKKskpeBN4vy9vgeJv/VPuz7Dkn30ZF1kkI=";
      specLicence = specFile "LICENSE" "sha256-mDtzc73empquVLey8fU8VFh4fLVupfSerj/nbFVENFs=";

      lockedBindgen =
        let
          lock = builtins.fromTOML (builtins.readFile (compiler + "/Cargo.lock"));
        in
        (lib.findFirst (p: p.name == "wasm-bindgen") null lock.package).version;
      checkBindgen = ''
        [ "$(wasm-bindgen --version)" = "wasm-bindgen ${lockedBindgen}" ] || {
          echo "wasm-bindgen-cli is $(wasm-bindgen --version), Cargo.lock has ${lockedBindgen}" >&2
          exit 1
        }
      '';
    in
    {
      packages = {
        inherit wat;

        wat-compiler = craneLib.mkCargoDerivation (
          crate
          // {
            doCheck = false;
            CARGO_BUILD_TARGET = "wasm32-unknown-unknown";
            CARGO_BUILD_RUSTFLAGS = cp.rustRemapFlags {
              inherit toolchain;
              inherit (crate) cargoVendorDir;
            };
            nativeBuildInputs = [ pkgs.jq ];
            buildPhaseCargoCommand = "cargoWithProfile build --lib --locked";
            installPhaseCommand = ''
              mkdir $out
              cp target/wasm32-unknown-unknown/release/wat_playground.wasm $out/
              cargo metadata --format-version 1 --locked --offline \
                --filter-platform wasm32-unknown-unknown > metadata.json
              # Every crate the module links, with its licence.
              jq -r '. as $m | ($m.resolve.nodes | map(.id)) as $ids
                | $m.packages | map(select(.id as $i | $ids | index($i)))
                | sort_by(.name, .version) | .[]
                | "\(.name) \(.version) \(.license // "unknown")"' metadata.json > $out/crates.txt
              # Their licence and copyright texts (_crates/notices.sh).
              bash ${./_crates/notices.sh} metadata.json \
                ${pkgs.spdx-license-list-data.text}/text > $out/crates.NOTICE.txt
            '';
          }
        );

        wat-glue = pkgs.runCommand "wat-glue" { nativeBuildInputs = [ pkgs.wasm-bindgen-cli ]; } ''
          ${checkBindgen}
          mkdir work $out
          wasm-bindgen --target no-modules --no-typescript --out-dir work \
            ${config.packages.wat-compiler}/wat_playground.wasm
          cp work/wat_playground.js work/wat_playground_bg.wasm $out/
        '';

        wat-instructions = config.npmTask {
          name = "wat-instructions";
          files = map (f: root + "/${f}") [
            "summaries.ts"
            "instruction.ts"
            "instructions.ts"
            "spec-index.ts"
          ];
          script = "node languages/wat/instructions.ts ${specIndex} ${specMacros} $TMPDIR/instructions.json";
          installPhase = ''
            mkdir $out
            cp $TMPDIR/instructions.json $out/
            cp ${specLicence} $out/LICENSE
          '';
        };

        wat-workers = config.npmTask {
          name = "wat-workers";
          files = [
            ../../languages/print.ts
          ]
          ++ map (f: root + "/${f}") [
            "build.ts"
            "calls.ts"
            "compiler.ts"
            "instruction.ts"
            "lsp.ts"
            "run.ts"
            "scan.ts"
            "spec-index.ts"
            "values.ts"
          ];
          script = ''
            mkdir -p $TMPDIR/workers
            node languages/wat/build.ts $TMPDIR/workers ${config.packages.wat-glue}/wat_playground.js
          '';
          installPhase = "cp -r $TMPDIR/workers $out";
        };
      };

      checks = {
        wat-conformance = cp.checkLanguage pkgs wat {
          invalid.text = "(module (func\n";
          diagnostic.text = "(module\n  (func (result i32)\n    (i64.const 1)))\n";
          hover = {
            text = "(module\n  (func (param i32)\n    (drop (i32.clz (local.get 0)))))\n";
            line = 2;
            character = 13;
            contains = "[i32] -> [i32]";
          };
          completion = {
            text = "(module\n  (func (result i32)\n    (i32.con)))\n";
            line = 2;
            character = 12;
            label = "i32.const";
          };
          definition = {
            text = "(module\n  (func $one (result i32) (i32.const 1))\n  (func (result i32) (call $one)))\n";
            line = 2;
            character = 29;
            target = {
              line = 1;
              character = 8;
            };
          };
        };

        wat-examples = cp.checkLanguage pkgs wat { };

        wat-behaviour = config.npmTask {
          name = "wat-behaviour";
          full = true;
          files = [ (root + "/check.ts") ];
          script = "node languages/wat/check.ts ${wat}";
        };

        wat-compiler-tests = craneLib.mkCargoDerivation (
          crate
          // {
            pnameSuffix = "-tests";
            buildPhaseCargoCommand = "cargo test --locked";
            installPhaseCommand = "touch $out";
          }
        );

        wat-wasm-bindgen =
          pkgs.runCommand "check-wat-wasm-bindgen" { nativeBuildInputs = [ pkgs.wasm-bindgen-cli ]; }
            ''
              ${checkBindgen}
              grep -q '^wasm-bindgen = "=${lockedBindgen}"$' ${compiler}/Cargo.toml
              touch $out
            '';
      };
    };
}
