# The Clingo language package (languages/clingo, docs/plan.md L55): answer set
# programming with clingo, from its own sources by Emscripten.
#
#   packages.clingo           the package directory: manifest.json, the workers,
#                             clingo.wasm, the grammar and the examples, with
#                             their licences
#   packages.clingo-library   clingo's static libraries for WebAssembly, built
#                             from its release source (_clingo/library.nix)
#   packages.clingo-wasm      clingo.wasm and clingo.js: those libraries under
#                             languages/clingo/playground.cpp, with Emscripten's
#                             glue
#   packages.clingo-workers   lsp.js, run.js and solver.js, bundled
#   checks.clingo-conformance the conformance kit: an unsafe variable, hover,
#                             completion and definition, every example,
#                             cancellation
#   checks.clingo-native      the first output prints what the native command
#                             prints, for the examples and for the programs of
#                             clingo's own tests (languages/clingo/native.check.ts)
#   checks.clingo-limits      input and arguments; a run that ends at its limit
#                             or with a full memory; runs of several documents
#                             at once, and Stop (languages/clingo/limits.check.ts)
#
# Two workers (the framework's docs/protocol.md §3), both on the same module:
#   lsp   clingo reads the program and grounds nothing: its own syntax errors
#         and unsafe variables.
#   run   the program, on Run. Five outputs show one run of the command: its
#         text, the answer sets, as tables and as graphs, the way to an optimum,
#         the statistics. A sixth shows the ground program.
# The run worker starts one more worker for each run, solver.js: clingo holds its
# thread until it ends, and only the end of a worker stops it at any point.
#
# Limits, from the inside out: clingo's own --time-limit, 60 seconds unless the
# arguments say otherwise, which ends a search with the summary; the end of the
# worker 3 seconds later, for a grounding that does not end; a module of at most
# 1 GB. While a run computes it reports a step, so `timeoutMs' is only for a
# worker that says nothing.
#
# No threads (clingo's --parallel-mode is not there) and no SharedArrayBuffer.
# `-fwasm-exceptions' uses WebAssembly's exception handling, which Chromium,
# Firefox and WebKit have.
#
# Licences: clingo, clasp, their libraries and Lua are MIT, but for the variant
# and wide-integer headers (BSL-1.0) and the optional header (CC0-1.0); the
# module also holds musl's C library (MIT), LLVM's C++ library (Apache-2.0 WITH
# LLVM-exception) and Emscripten's runtime (MIT). The grammar is the package's own.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/clingo;
  sources = lib.fileset.unions [
    (lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name) root)
    ../../languages/command.ts
    ../../languages/command-worker.ts
    ../../languages/nested.ts
    ../../languages/ended.ts
    ../../languages/runs.check.ts
    ../../languages/shared-run.ts
    ../../languages/show.ts
  ];

  table = "application/vnd.playground.table+json";
  marks = "application/vnd.playground.diagnostics+json";

  # The five parts of one run (languages/clingo/solve.ts), each useful alone, and
  # the ground program (a run of its own).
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
      takes = [
        "stdin"
        "argv"
      ];
      # Each the same, so that the reader sets it once for all outputs.
      params = [
        {
          id = "models";
          title = "Answer sets at most (0: all)";
          type = "integer";
          default = 1;
          minimum = 0;
          maximum = 1000000;
        }
        {
          id = "seconds";
          title = "Seconds at most";
          type = "integer";
          default = 60;
          minimum = 1;
          maximum = 600;
        }
      ];
    };
  outputs = map output [
    {
      id = "run";
      title = "Output";
      kinds = [
        "text/x-ansi"
        marks
      ];
    }
    {
      id = "answers";
      title = "Answer sets";
      kinds = [
        table
        "text/plain"
      ];
    }
    {
      id = "graph";
      title = "Graph";
      kinds = [
        "application/vnd.playground.trace+json"
        "application/vnd.playground.graph+json"
        "text/plain"
      ];
    }
    {
      id = "optimization";
      title = "Optimization";
      kinds = [
        table
        "text/plain"
      ];
    }
    {
      id = "statistics";
      title = "Statistics";
      kinds = [ "text/plain" ];
    }
    {
      id = "ground";
      title = "Ground program";
      kinds = [
        "application/vnd.playground.code+json"
        "text/plain"
        "text/x-ansi"
      ];
    }
  ];

  # `shows`: the outputs whose text the examples check compares. The first output
  # has times in it (native.check.ts compares it).
  examples = [
    {
      name = "The shortest round trip";
      file = "tour";
      shows = [ "answers" ];
    }
    {
      name = "A timetable for exams";
      file = "exams";
      shows = [ "answers" ];
    }
    {
      name = "The fewest fire stations";
      file = "stations";
      shows = [ "graph" ];
    }
    {
      name = "Three jugs, step by step";
      file = "planning";
      shows = [
        "answers"
        "graph"
      ];
    }
    {
      name = "A word square, with Lua";
      file = "square";
      shows = [ "answers" ];
    }
    {
      name = "Input: who works when";
      file = "input";
      stdin = "examples/input.stdin";
      argv = [
        "-c"
        "shifts=3"
        "0"
      ];
      shows = [ ];
    }
    {
      name = "An unsafe variable";
      file = "unsafe";
      shows = [ "answers" ];
      status = "error";
    }
  ];

  mkPackage =
    pkgs:
    let
      inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) clingo-wasm clingo-workers;
      inherit (pkgs.clingo) version;
      source = {
        name = "Clingo";
        description = "Answer set programming with clingo in your browser: grounding, search and optimization, its answer sets as tables and graphs, and its errors as you type. The input is a second file of facts or rules, the arguments are clingo's own. #script takes Lua, not Python. One thread, 1 GB of memory, and 60 seconds unless --time-limit says otherwise; #include finds only <incmode>.";
        inherit version outputs;
        aliases = [
          "asp"
          "gringo"
          "clasp"
        ];
        extensions = [ ".lp" ];
        grammar = {
          scopeName = "source.clingo";
          path = "clingo.tmLanguage.json";
        };
        editor = {
          comments = {
            line = "%";
            block = [
              "%*"
              "*%"
            ];
          };
          indentAfter = [ ":-" ];
          indentUnit = "    ";
          wordChars = "#'";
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
                  "clingo.wasm"
                  "config.json"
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
                  "solver.js"
                  "clingo.wasm"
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
            path = "examples/${e.file}.lp";
          }
          // lib.optionalAttrs (e.shows != [ ]) {
            expected = lib.genAttrs e.shows (o: "examples/${e.file}.${o}.expected");
          }
          // lib.intersectAttrs {
            argv = null;
            status = null;
            stdin = null;
          } e
        ) examples;
        license = "(MIT OR Apache-2.0) AND MIT AND BSL-1.0 AND CC0-1.0 AND Apache-2.0 WITH LLVM-exception AND SunPro";
      };
      src = pkgs.runCommand "playground-clingo-files" { } ''
        mkdir -p $out/examples
        cp ${clingo-workers}/{lsp,run,solver}.js $out/
        cp ${clingo-wasm}/{clingo.wasm,*.LICENSE} $out/
        cp ${pkgs.writeText "config.json" (builtins.toJSON { inherit version; })} $out/config.json
        cp ${root}/clingo.tmLanguage.json $out/
        cp ${root}/examples/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      id = "clingo";
      inherit src source;
    };
in
{
  flake.engines.clingo = cp.mkEngine "clingo" (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      inherit (pkgs.clingo) version;
      package = mkPackage pkgs;
    in
    {
      toolchains.clingo.source = "https://github.com/potassco/clingo";

      packages = {
        clingo-library = import ./_clingo/library.nix { inherit pkgs; };

        clingo-wasm =
          let
            library = config.packages.clingo-library;
          in
          pkgs.runCommand "clingo-wasm-${version}" { nativeBuildInputs = [ pkgs.emscripten ]; } ''
            # Emscripten builds its C library into a cache on first use.
            export HOME=$TMPDIR EM_CACHE=$TMPDIR/em-cache
            mkdir -p $out
            # With Emscripten's glue: clingo reads its program from a file and
            # its input from a stream. MAXIMUM_MEMORY: 1 GB. STACK_SIZE: 16 MiB,
            # as clingo recurses into terms.
            em++ -O2 -std=c++14 -fwasm-exceptions $(cat ${library}/defines) \
              -Wno-deprecated-declarations \
              -I${library}/include \
              ${root + "/playground.cpp"} \
              -L${library}/lib -lluaclingo -lclingo -lgringo -lreify -lclasp -lpotassco -llua \
              -sMODULARIZE -sENVIRONMENT=worker \
              -sFORCE_FILESYSTEM -sEXPORTED_RUNTIME_METHODS=FS,callMain \
              -sEXPORTED_FUNCTIONS=_main,_pg_check \
              -sALLOW_MEMORY_GROWTH -sMAXIMUM_MEMORY=1073741824 \
              -sSTACK_SIZE=16777216 -sINITIAL_MEMORY=33554432 \
              -o $out/clingo.js
            cp ${library}/licences/* $out/
            cp ${(import ./_musl.nix { inherit pkgs; }).emscripten} $out/musl.LICENSE
            cp ${pkgs.emscripten}/share/emscripten/system/lib/libcxx/LICENSE.TXT $out/libcxx.LICENSE
            cp ${pkgs.emscripten}/share/emscripten/LICENSE $out/emscripten.LICENSE
          '';

        clingo-workers = config.npmTask {
          name = "clingo-workers";
          files = [ sources ];
          script = "node languages/clingo/build.ts $TMPDIR/workers ${config.packages.clingo-wasm}/clingo.js";
          installPhase = "cp -r $TMPDIR/workers $out";
        };

        clingo = package;
      };

      checks = {
        clingo-conformance = cp.checkLanguage pkgs package {
          diagnostic.text = "bird(tux).\nflies(X) :- not penguin(X).\n";
          hover = {
            text = "#show bird/1.\nbird(tux).\n";
            line = 0;
            character = 2;
            contains = "#show";
          };
          completion = {
            text = "chicken(berta).\nbird(X) :- chi";
            line = 1;
            character = 14;
            label = "chicken";
          };
          definition = {
            text = "chicken(berta).\nbird(X) :- chicken(X).\n";
            line = 1;
            character = 13;
            target = {
              line = 0;
              character = 0;
            };
          };
          wordCompletion = {
            text = "#mini";
            line = 0;
            character = 5;
            label = "#minimize";
          };
        };

        clingo-native = config.npmTask {
          name = "clingo-native";
          full = true;
          files = [ sources ];
          script = "node languages/clingo/native.check.ts ${package} ${lib.getExe' pkgs.clingo "clingo"} ${pkgs.clingo.src}/app/clingo/tests";
        };
        clingo-limits = config.npmTask {
          name = "clingo-limits";
          full = true;
          files = [ sources ];
          script = "node languages/clingo/limits.check.ts ${package}";
        };
      };
    };
}
