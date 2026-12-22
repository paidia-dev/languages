# The SMT-LIB language package (languages/smtlib, docs/plan.md L40): SMT-LIB 2
# on Z3.
#
#   packages.smtlib           the package directory: manifest.json, the two
#                             workers, z3.wasm, the grammar and the examples,
#                             with their licences
#   packages.smtlib-z3        Z3's static library for WebAssembly, built from
#                             its release source (_smtlib/z3.nix)
#   packages.smtlib-wasm      z3.wasm: that library under
#                             languages/smtlib/playground.cpp, a standalone
#                             module with no JavaScript glue
#   packages.smtlib-workers   lsp.js and run.js, the two workers bundled
#   checks.smtlib-conformance the conformance kit: a sort error, hover and
#                             completion, every example, cancellation
#   checks.smtlib-examples    the examples again, as the kit does not count
#                             them separately
#   checks.smtlib-limits      a hard problem ends as `unknown` with its reason,
#                             at the time limit and at a memory limit; scripts
#                             that run at once do not touch each other and
#                             leave the worker time for its messages
#                             (languages/smtlib/limits.check.ts)
#
# Two workers (the framework's docs/protocol.md §3), both on the same module:
#   lsp   Z3 reads the script and solves nothing: its own syntax and sort
#         errors, and the sorts of what the script declares.
#   run   the script, command by command, on Run. Four outputs show the parts
#         of one solve: the answers, the model, the unsat core and the proof.
# Two, not one, so that a long search does not hold the editor.
#
# Limits, from the inside out: Z3 stops a command after about 20 seconds
# (languages/smtlib/messages.ts) and a search past 512 MB, and a check-sat then
# answers `unknown`; Z3 ends at 960 MB (playground.cpp), below the module's
# 1 GB; the host restarts the worker when one command takes `timeoutMs`. Each
# running script has an instance of the module, so these are its own.
#
# Neither threads nor SharedArrayBuffer. `-fwasm-exceptions` uses WebAssembly's
# exception handling, which Chromium, Firefox and WebKit have.
#
# Licences: Z3 is MIT; the module also holds musl's C library (MIT), LLVM's C++
# library (Apache-2.0 WITH LLVM-exception) and Emscripten's runtime (MIT). The
# grammar is the package's own.
{
  inputs,
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/smtlib;
  sources = lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name) root;

  # What the wasm module's version must be: Z3's own headers say it.
  version = lib.head (builtins.match ".*/z3-([0-9.]+)\\.tar\\.gz" z3Url);
  z3Url = (lib.importJSON ../../nix/inputs/flake.lock).nodes.z3.locked.url;

  # The four parts of one solve (languages/smtlib/solve.ts), each useful alone.
  output =
    {
      id,
      title,
      kinds,
    }:
    {
      inherit id title kinds;
      triggers = [ "run" ];
      timeoutMs = 60000;
    };
  outputs = map output [
    {
      id = "run";
      title = "Answers";
      kinds = [ "text/x-ansi" ];
    }
    {
      id = "model";
      title = "Model";
      kinds = [
        "application/vnd.playground.table+json"
        "text/plain"
      ];
    }
    {
      id = "core";
      title = "Unsat core";
      kinds = [
        "application/vnd.playground.table+json"
        "text/plain"
      ];
    }
    {
      id = "proof";
      title = "Proof";
      kinds = [
        "application/vnd.playground.code+json"
        "text/plain"
      ];
    }
  ];

  # `shows`: the outputs whose text the examples check compares.
  examples = [
    {
      name = "A puzzle";
      file = "puzzle";
      shows = [ "model" ];
    }
    {
      name = "Integer arithmetic";
      file = "integers";
      shows = [ "model" ];
    }
    {
      name = "Bit-vectors";
      file = "bitvectors";
      shows = [ "model" ];
    }
    {
      name = "An unsat core";
      file = "core";
      shows = [ "core" ];
    }
    {
      name = "A map in three colours";
      file = "colouring";
      shows = [ "model" ];
    }
    {
      name = "A proof";
      file = "proof";
      shows = [ "proof" ];
    }
    {
      name = "A sort error";
      file = "error";
      shows = [ ];
      status = "error";
    }
  ];

  mkPackage =
    pkgs:
    let
      inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) smtlib-wasm smtlib-workers;
      source = {
        name = "SMT-LIB";
        description = "SMT-LIB 2 on the Z3 solver in your browser: is there a value that makes every assertion true? Models, unsat cores and proofs; syntax and sort errors as you type. A check-sat that takes 20 seconds answers unknown; there is no include.";
        inherit version outputs;
        aliases = [
          "smt"
          "smt2"
          "z3"
        ];
        extensions = [ ".smt2" ];
        grammar = {
          scopeName = "source.smtlib";
          path = "smtlib.tmLanguage.json";
        };
        editor = {
          comments.line = ";";
          brackets = [
            [
              "("
              ")"
            ]
          ];
          indentUnit = "  ";
          # What a symbol or a keyword holds, but `@', which SMT-LIB keeps for
          # solvers: the manifest takes 16.
          wordChars = "~!$%^&*-+=<>.?/:";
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
                  "z3.wasm"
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
                  "z3.wasm"
                  "config.json"
                ];
                policy = "wasm";
              }
            ];
          }
        ];
        examples = map (
          e:
          {
            inherit (e) name;
            path = "examples/${e.file}.smt2";
            expectedOutputs = lib.genAttrs ([ "run" ] ++ e.shows) (o: "examples/${e.file}.${o}.expected");
          }
          // lib.optionalAttrs (e ? status) { inherit (e) status; }
        ) examples;
        license = "(MIT OR Apache-2.0) AND MIT AND Apache-2.0 WITH LLVM-exception";
      };
      src = pkgs.runCommand "playground-smtlib-files" { } ''
        mkdir -p $out/examples
        cp ${smtlib-workers}/{lsp,run}.js $out/
        cp ${smtlib-wasm}/{z3.wasm,*.LICENSE} $out/
        cp ${pkgs.writeText "config.json" (builtins.toJSON { inherit outputs; })} $out/config.json
        cp ${root}/smtlib.tmLanguage.json $out/
        cp ${root}/examples/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      id = "smtlib";
      inherit src source;
    };
in
{
  flake.engines.smtlib = cp.mkEngine "smtlib" (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      package = mkPackage pkgs;
    in
    {
      packages = {
        smtlib-z3 = import ./_smtlib/z3.nix {
          inherit pkgs;
          src = inputs.z3;
        };

        smtlib-wasm =
          let
            z3 = config.packages.smtlib-z3;
          in
          pkgs.runCommand "smtlib-wasm-${version}" { nativeBuildInputs = [ pkgs.emscripten ]; } ''
            # Emscripten builds its C library into a cache on first use.
            export HOME=$TMPDIR EM_CACHE=$TMPDIR/em-cache
            mkdir -p $out
            # STANDALONE_WASM and --no-entry: a module with no glue and an
            # `_initialize`. MAXIMUM_MEMORY: 1 GB, above Z3's own bounds.
            # STACK_SIZE: 16 MiB, as Z3 recurses into terms. The other entry
            # points are exported where playground.cpp defines them.
            em++ -O2 -std=c++20 -fwasm-exceptions $(cat ${z3}/defines) \
              -I${z3}/include \
              ${root}/playground.cpp ${z3}/lib/libz3.a \
              -sSTANDALONE_WASM -sFILESYSTEM=0 --no-entry \
              -sALLOW_MEMORY_GROWTH -sMAXIMUM_MEMORY=1073741824 \
              -sSTACK_SIZE=16777216 -sINITIAL_MEMORY=33554432 \
              -sEXPORTED_FUNCTIONS=_malloc,_free \
              -o $out/z3.wasm
            cp ${z3}/LICENSE.txt $out/z3.LICENSE
            cp ${pkgs.emscripten}/share/emscripten/system/lib/libc/musl/COPYRIGHT $out/musl.LICENSE
            cp ${pkgs.emscripten}/share/emscripten/system/lib/libcxx/LICENSE.TXT $out/libcxx.LICENSE
            cp ${pkgs.emscripten}/share/emscripten/LICENSE $out/emscripten.LICENSE
          '';

        smtlib-workers = config.npmTask {
          name = "smtlib-workers";
          files = [ sources ];
          script = "node languages/smtlib/build.ts $TMPDIR/workers";
          installPhase = "cp -r $TMPDIR/workers $out";
        };

        smtlib = package;
      };

      checks = {
        smtlib-conformance = cp.checkLanguage pkgs package {
          diagnostic.text = "(declare-const x Int)\n(assert (> x \"a\"))\n";
          hover = {
            text = "(declare-fun f (Int Bool) Int)\n(assert (> (f 1 true) 0))\n";
            line = 1;
            character = 12;
            contains = "(declare-fun f (Int Bool) Int)";
          };
          completion = {
            text = "(declare-const chickens Int)\n(assert (> chi";
            line = 1;
            character = 14;
            label = "chickens";
          };
          definition = {
            text = "(declare-const x Int)\n(assert (> x 0))\n";
            line = 1;
            character = 11;
            target = {
              line = 0;
              character = 15;
            };
          };
          # Each search ends at the script's limit; another script has its turn between two.
          waits.text = ''
            (set-option :timeout 60)
            (declare-const x Int) (declare-const y Int) (declare-const z Int)
            (assert (= (+ (* x x x) (* y y y) (* z z z)) 114))
            (check-sat) (check-sat) (check-sat) (check-sat) (check-sat) (check-sat) (check-sat)
          '';
          wordCompletion = {
            text = "(set-option :produce-unsat-c";
            line = 0;
            character = 28;
            label = ":produce-unsat-cores";
          };
        };
        smtlib-examples = cp.checkLanguage pkgs package { };

        smtlib-limits = config.npmTask {
          name = "smtlib-limits";
          full = true;
          files = [ sources ];
          script = "node languages/smtlib/limits.check.ts ${package} ${config.packages.smtlib-wasm}/z3.wasm";
        };
      };
    };
}
