# The MiniZinc language package (languages/minizinc, docs/plan.md L55): models
# of constraints, with MiniZinc's compiler and four solvers, from their own
# sources by Emscripten.
#
#   packages.minizinc         the package directory: manifest.json, the workers,
#                             minizinc.wasm, MiniZinc's library, the grammar and
#                             the examples, with their licences
#   packages.minizinc-gecode, -chuffed, -highs, -cbc
#                             the solvers' static libraries for WebAssembly
#                             (_minizinc/solvers.nix)
#   packages.minizinc-library MiniZinc's own (_minizinc/library.nix)
#   packages.minizinc-wasm    minizinc.wasm and minizinc.js: those libraries under
#                             languages/minizinc/playground.cpp, with
#                             Emscripten's glue
#   packages.minizinc-workers lsp.js, run.js and solver.js, bundled; the library
#                             and its documentation as JSON
#   checks.minizinc-conformance
#                             the conformance kit: a type error, hover,
#                             completion and definition, every example,
#                             cancellation
#   checks.minizinc-upstream  MiniZinc's own tests give what they call right, each
#                             with one of its solvers
#                             (languages/minizinc/upstream.check.ts)
#   checks.minizinc-limits    data and arguments; a run that ends at its limit or
#                             with a full memory; runs of several documents at
#                             once, and Stop; the editor's mark behind letters of
#                             several bytes (languages/minizinc/limits.check.ts)
#
# Two workers (the framework's docs/protocol.md §3), both on the same module:
#   lsp   MiniZinc reads the model without its data and solves nothing: its own
#         syntax and type errors.
#   run   the model, on Run. Six outputs show one run of the command: its text,
#         the solution, what the model draws, the way to an optimum, the
#         statistics, the flat model.
# The run worker starts one more worker for each run, solver.js: MiniZinc holds
# its thread until it ends, and only the end of a worker stops it at any point.
#
# Limits, from the inside out: MiniZinc's own --time-limit, 60 seconds unless the
# arguments say otherwise, which ends a search with the best solution found; the
# end of the worker 5 seconds later, for a model that is still compiled; a module
# of at most 2 GB. While a run computes it reports a step, so `timeoutMs' is only
# for a worker that says nothing.
#
# No threads and no SharedArrayBuffer. `-fwasm-exceptions' uses WebAssembly's
# exception handling, which Chromium, Firefox and WebKit have.
#
# Licences: MiniZinc is MPL-2.0; Gecode, Chuffed, HiGHS, tree-sitter, tree-feller
# and miniz are MIT, and so is what Chuffed has of MiniSat; a part of Gecode is
# BSL-1.0, one of HiGHS Zlib, one of tree-sitter ICU, and a hash function of
# Chuffed's is in the public domain; Cbc and its libraries are EPL-2.0,
# unmodified. minizinc.SOURCE.txt says where the sources of MiniZinc and Cbc
# are, as their licences ask. The module also holds musl's C
# library (MIT), LLVM's C++ library (Apache-2.0 WITH LLVM-exception) and
# Emscripten's runtime (MIT). The grammar is the package's own.
{
  inputs,
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/minizinc;
  sources = lib.fileset.unions [
    (lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name) root)
    ../../languages/chart.ts
    ../../languages/command.ts
    ../../languages/command-worker.ts
    ../../languages/described.ts
    ../../languages/ended.ts
    ../../languages/nested.ts
    ../../languages/runs.check.ts
    ../../languages/shared-run.ts
    ../../languages/show.ts
  ];
  urlOf = input: (lib.importJSON ../../nix/inputs/flake.lock).nodes.${input}.locked.url;
  # The version is in the input's address.
  version = lib.head (builtins.match ".*/tags/([0-9.]+)\\.tar\\.gz" (urlOf "minizinc"));

  table = "application/vnd.playground.table+json";

  # The six parts of one run (languages/minizinc/solve.ts), each useful alone.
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
      # Each the same, so that the reader sets it once for the six.
      params = [
        {
          id = "seconds";
          title = "Seconds at most";
          type = "integer";
          default = 60;
          minimum = 1;
          maximum = 600;
        }
        {
          id = "all";
          title = "All solutions";
          type = "boolean";
          default = false;
        }
      ];
    };
  outputs = map output [
    {
      id = "run";
      title = "Output";
      kinds = [
        "text/x-ansi"
        "application/vnd.playground.diagnostics+json"
      ];
    }
    {
      id = "solution";
      title = "Solution";
      kinds = [
        table
        "text/plain"
      ];
    }
    {
      id = "drawing";
      title = "Drawing";
      kinds = [
        "image/svg+xml"
        "application/vnd.playground.graph+json"
        "application/vnd.playground.trace+json"
        table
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
      kinds = [
        table
        "text/plain"
      ];
    }
    {
      id = "flatzinc";
      title = "Flat model";
      kinds = [
        "application/vnd.playground.code+json"
        "text/plain"
      ];
    }
  ];

  # `shows`: the outputs whose text the examples check compares.
  examples = [
    {
      name = "A baker's morning";
      file = "bakery";
      shows = [
        "run"
        "solution"
        "drawing"
      ];
    }
    {
      name = "Boxes in a van";
      file = "boxes";
      shows = [
        "run"
        "drawing"
      ];
    }
    {
      name = "Added or multiplied: 7.11";
      file = "prices";
      shows = [
        "run"
        "solution"
      ];
    }
    {
      name = "Packing a bag";
      file = "bag";
      shows = [
        "run"
        "solution"
      ];
    }
    {
      name = "The shortest way through a town";
      file = "way";
      shows = [
        "run"
        "drawing"
      ];
    }
    {
      name = "Input: the clues of a sudoku";
      file = "input";
      stdin = "examples/input.stdin";
      argv = [
        "-a"
        "--solver"
        "chuffed"
      ];
      shows = [
        "run"
        "solution"
      ];
    }
    {
      name = "A mistake that the types find";
      file = "error";
      shows = [ "run" ];
      status = "error";
    }
  ];

  mkPackage =
    pkgs:
    let
      inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) minizinc-wasm minizinc-workers;
      source = {
        name = "MiniZinc";
        description = "Constraint models in MiniZinc, solved in your browser by Gecode, Chuffed, HiGHS or CBC, the last two for floats too: the solutions, better and better, as tables and as the drawings of ide/vis.mzn, the statistics and the flat model; type errors as you type. The input is the model's data, in MiniZinc's notation or as JSON, and the arguments are MiniZinc's own, such as --solver chuffed or -a. One thread, 2 GB of memory, and 60 seconds unless --time-limit says otherwise.";
        inherit version outputs;
        aliases = [ "mzn" ];
        extensions = [ ".mzn" ];
        grammar = {
          scopeName = "source.minizinc";
          path = "minizinc.tmLanguage.json";
        };
        editor = {
          comments = {
            line = "%";
            block = [
              "/*"
              "*/"
            ];
          };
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
                  "minizinc.wasm"
                  "library.json"
                  "library-docs.json"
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
                  "minizinc.wasm"
                  "library.json"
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
            path = "examples/${e.file}.mzn";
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
        license = "(MIT OR Apache-2.0) AND MPL-2.0 AND MIT AND EPL-2.0 AND BSL-1.0 AND Zlib AND ICU AND LicenseRef-Public-Domain AND Apache-2.0 WITH LLVM-exception AND SunPro";
      };
      src = pkgs.runCommand "playground-minizinc-files" { } ''
        mkdir -p $out/examples
        cp ${minizinc-workers}/*.{js,json} $out/
        cp ${minizinc-wasm}/{minizinc.wasm,*.LICENSE} $out/
        cat > $out/minizinc.SOURCE.txt <<'EOF'
        minizinc.wasm and library.json hold programs in compiled form. These are unmodified; their
        source is free to download:

          MiniZinc, under the MPL-2.0 (minizinc.LICENSE)
            ${urlOf "minizinc"}
          Cbc and its libraries, under the EPL-2.0 (Cbc.LICENSE and those of the libraries)
            Cbc        ${urlOf "cbc"}
            Clp        ${pkgs.clp.src.url}
            Cgl        ${pkgs.cgl.src.url}
            Osi        ${pkgs.osi.src.url}
            CoinUtils  ${pkgs.coin-utils.src.url}

        This build (modules/languages/minizinc.nix): https://github.com/paidia-dev/languages
        EOF
        cp ${pkgs.writeText "config.json" (builtins.toJSON { inherit version; })} $out/config.json
        cp ${root}/minizinc.tmLanguage.json $out/
        cp ${root}/examples/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      id = "minizinc";
      inherit src source;
    };
in
{
  flake.engines.minizinc = cp.mkEngine "minizinc" (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      solvers = import ./_minizinc/solvers.nix {
        inherit pkgs;
        cbcSource = inputs.cbc;
      };
      package = mkPackage pkgs;
      # MiniZinc's own tests, as JSON.
      tests = pkgs.runCommand "minizinc-tests.json" {
        nativeBuildInputs = [ (pkgs.python3.withPackages (python: [ python.pyyaml ])) ];
      } "python3 ${./_minizinc/tests.py} ${inputs.minizinc}/tests/spec > $out";
    in
    {
      toolchains.minizinc = {
        source = "https://github.com/MiniZinc/libminizinc";
        tag = "*";
      };

      packages = lib.mapAttrs' (name: lib.nameValuePair "minizinc-${name}") solvers // {
        minizinc-library = import ./_minizinc/library.nix {
          inherit pkgs version solvers;
          src = inputs.minizinc;
          treeSitter = inputs.minizinc-tree-sitter;
          treeFeller = inputs.minizinc-tree-feller;
        };

        minizinc-wasm =
          let
            library = config.packages.minizinc-library;
          in
          pkgs.runCommand "minizinc-wasm-${version}" { nativeBuildInputs = [ pkgs.emscripten ]; } ''
            # Emscripten builds its C library into a cache on first use.
            export HOME=$TMPDIR EM_CACHE=$TMPDIR/em-cache
            mkdir -p $out
            # With Emscripten's glue: MiniZinc reads its model, its data and its
            # library from files. MAXIMUM_MEMORY: 2 GB. STACK_SIZE: 16 MiB, as
            # the compiler recurses into expressions.
            em++ -O2 -std=c++17 -fwasm-exceptions \
              -I${library}/include \
              ${root + "/playground.cpp"} ${library}/lib/libmzn.a \
              ${lib.concatMapStringsSep " " (solver: "${solver}/lib/*.a") (lib.attrValues solvers)} \
              -sMODULARIZE -sENVIRONMENT=worker \
              -sFORCE_FILESYSTEM -sEXPORTED_RUNTIME_METHODS=FS,callMain \
              -sEXPORTED_FUNCTIONS=_main,_pg_check \
              -sALLOW_MEMORY_GROWTH -sMAXIMUM_MEMORY=2147483648 \
              -sSTACK_SIZE=16777216 -sINITIAL_MEMORY=33554432 \
              -o $out/minizinc.js
            cp ${library}/licences/* $out/
            cp ${(import ./_musl.nix { inherit pkgs; }).emscripten} $out/musl.LICENSE
            cp ${pkgs.emscripten}/share/emscripten/system/lib/libcxx/LICENSE.TXT $out/libcxx.LICENSE
            cp ${pkgs.emscripten}/share/emscripten/LICENSE $out/emscripten.LICENSE
          '';

        minizinc-workers = config.npmTask {
          name = "minizinc-workers";
          files = [ sources ];
          script = "node languages/minizinc/build.ts $TMPDIR/workers ${config.packages.minizinc-wasm}/minizinc.js ${config.packages.minizinc-library}/share/minizinc";
          installPhase = "cp -r $TMPDIR/workers $out";
        };

        minizinc = package;
      };

      checks = {
        minizinc-conformance = cp.checkLanguage pkgs package {
          diagnostic.text = "var 1..9: x;\nconstraint x = \"a\";\nsolve satisfy;\n";
          hover = {
            text = "include \"alldifferent.mzn\";\narray[1..3] of var 1..3: x;\nconstraint alldifferent(x);\n";
            line = 2;
            character = 14;
            contains = "pairwise different";
          };
          completion = {
            text = "var 1..9: chickens;\nconstraint chi";
            line = 1;
            character = 14;
            label = "chickens";
          };
          definition = {
            text = "var 1..9: chickens;\nconstraint chickens > 3;\n";
            line = 1;
            character = 13;
            target = {
              line = 0;
              character = 10;
            };
          };
        };

        minizinc-upstream = config.npmTask {
          name = "minizinc-upstream";
          full = true;
          files = [ sources ];
          script = "node languages/minizinc/upstream.check.ts ${package} ${tests}";
        };
        minizinc-limits = config.npmTask {
          name = "minizinc-limits";
          full = true;
          files = [ sources ];
          script = "node languages/minizinc/limits.check.ts ${package}";
        };
      };
    };
}
