# The LLVM IR language package (languages/llvm-ir; docs/plan.md L48): the intermediate
# language of LLVM as a text, checked, run and optimized by LLVM's own tools in the browser. The
# compiler is the C package's file (`llvm.wasm', _cc/toolchain.nix), so a page with both fetches it
# once.
#
#   engines.llvm-ir           pkgs { }: a package directory built by `lib.mkLanguage'
#   packages.llvm-ir          that
#   packages.llvm-ir-reader   ir.wasm: LLVM's reader, verifier, lint and interpreter, for the editor
#                             too, which needs no compiler (_llvm-ir/ir.nix)
#   packages.llvm-ir-libraries
#                             what that is made of
#   packages.llvm-ir-runtime, llvm-ir-library64
#                             what a program is linked with: for 32 bits beside the C package's
#                             library, for 64 with Emscripten's
#   packages.llvm-ir-texts    from LLVM's source: reference.json, what the editor says of a word
#                             (languages/llvm-ir/reference.ts), and the grammar (grammar.ts)
#   packages.llvm-ir-workers  the workers bundled: lsp.js for the editor, run.js
#   checks.llvm-ir-conformance   the conformance kit: a diagnostic, hover and completion, every
#                             example, cancellation
#   checks.llvm-ir-input      the standard input and an argument reach the program
#                             (languages/llvm-ir/input.check.ts)
#   checks.llvm-ir-tests      the verdicts on a page's tests (languages/llvm-ir/tests.check.ts, L92)
#   checks.llvm-ir-behaviour  programs beside the examples, each output, what a program that fails
#                             says, and the editor (languages/llvm-ir/behaviour.check.ts)
#   checks.llvm-ir-native     a suite of programs and passes against LLVM's own clang and `opt' for
#                             Linux (languages/llvm-ir/native.check.ts)
#
# Two workers (the framework's docs/protocol.md §3):
#   lsp   ir.wasm: errors as they are typed, hover, completion, definitions
#   run   both programs: the run, the interpreter that sees undefined behaviour, the text after
#         passes and at a level of optimization, the control flow, the WebAssembly
# Two, not one, so that a program that never ends restarts the runner and not the editor's
# diagnostics, and the editor waits for no compiler.
#
# A program may use WebAssembly's exceptions in their standard form (C's `longjmp'), which the
# probe `exnref' asks for. A text for a 64-bit machine is one with a 64-bit memory: the worker asks
# whether the browser has them when such a text runs, as all but the run works without. The policy
# is `wasm'. No thread, no network.
#
# To move to another LLVM: _cc/toolchain.nix.
#
# Licences: LLVM's, and its C library's, as the C package has them (cc.nix). Emscripten's library is
# musl and dlmalloc too, and compiler-rt; what is its own is MIT. The language reference is under
# LLVM's own.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/llvm-ir;
  steps = import ./_steps.nix;
  tests = import ./_tests.nix;
  toolchainFor = pkgs: import ./_cc/toolchain.nix { inherit pkgs lib; };
  irFor =
    pkgs:
    import ./_llvm-ir/ir.nix {
      inherit pkgs lib;
      toolchain = toolchainFor pkgs;
    };

  # The passes to choose from: as `opt' takes them inside a function's pipeline, but for one that
  # works on the functions that call each other (`cgscc').
  passes = [
    {
      id = "mem2reg";
      title = "variables to values";
    }
    {
      id = "sroa";
      title = "variables and parts of structures to values";
    }
    {
      id = "instcombine";
      title = "simpler instructions";
    }
    {
      id = "simplifycfg";
      title = "fewer blocks and branches";
    }
    {
      id = "early-cse";
      title = "obvious repeats computed once";
    }
    {
      id = "gvn";
      title = "nothing computed twice";
    }
    {
      id = "sccp";
      title = "constants, through branches";
    }
    {
      id = "reassociate";
      title = "sums and products in a better order";
    }
    {
      id = "adce";
      title = "unused code removed";
    }
    {
      id = "loop-rotate";
      title = "a loop's test at its end";
      pipeline = "loop(loop-rotate)";
    }
    {
      id = "licm";
      title = "what never changes, out of the loop";
      pipeline = "loop-mssa(licm)";
    }
    {
      id = "indvars";
      title = "one counter for a loop";
      pipeline = "loop(indvars)";
    }
    {
      id = "loop-unroll";
      title = "a loop's rounds one after the other";
    }
    {
      id = "tailcallelim";
      title = "recursion to a loop";
    }
    {
      id = "inline";
      title = "a function in place of its call";
      on = "cgscc";
    }
  ];
  passOption = id: title: first: {
    inherit id title;
    values = [
      first
    ]
    ++ map (pass: {
      inherit (pass) id;
      title = "${pass.id}: ${pass.title}";
    }) passes;
  };
  none = {
    id = "none";
    title = "none";
  };

  level = {
    o0 = "none (-O0)";
    o1 = "some (-O1)";
    o2 = "full (-O2)";
    o3 = "more, and larger code (-O3)";
    os = "for size (-Os)";
  };
  optimize = default: {
    id = "optimize";
    title = "Optimization";
    values = lib.mapAttrsToList (id: title: { inherit id title; }) level;
    inherit default;
  };

  timeoutMs = 60000;
  # What is wrong in the text is said in each output, with its place.
  problems = "application/vnd.playground.diagnostics+json";
  code = [
    "application/vnd.playground.code+json"
    "text/x-ansi"
    problems
  ];
  outputs = [
    {
      id = "run";
      title = "Output";
      triggers = [ "run" ];
      takes = [
        "stdin"
        "argv"
      ];
      kinds = [
        "text/x-ansi"
        problems
      ];
      options = [ (optimize "o0") ];
      inherit timeoutMs;
    }
    {
      id = "interpreter";
      title = "Interpreter";
      triggers = [ "run" ];
      takes = [
        "stdin"
        "argv"
      ];
      kinds = [
        "text/x-ansi"
        "application/vnd.playground.table+json"
        problems
      ];
      inherit timeoutMs;
    }
    (steps.output {
      takes = [
        "stdin"
        "argv"
      ];
      inherit timeoutMs;
    })
    {
      id = "passes";
      title = "Passes";
      triggers = [ "change" ];
      kinds = code;
      options = [
        (passOption "pass" "Pass" {
          id = "run-line";
          title = "the text's RUN line, or mem2reg";
        })
        (passOption "second" "Then" none)
        (passOption "third" "Then" none)
      ];
      inherit timeoutMs;
    }
    {
      id = "optimized";
      title = "Optimized";
      triggers = [ "change" ];
      kinds = code;
      options = [ (optimize "o2") ];
      inherit timeoutMs;
    }
    {
      id = "graph";
      title = "Control flow";
      triggers = [ "change" ];
      kinds = [
        "application/vnd.playground.graph+json"
        "text/x-ansi"
        problems
      ];
      inherit timeoutMs;
    }
    {
      id = "wasm";
      title = "WebAssembly";
      triggers = [ "change" ];
      kinds = code;
      options = [ (optimize "o1") ];
      inherit timeoutMs;
    }
    (tests.output timeoutMs)
  ];

  examples = [
    {
      name = "LLVM sees through a loop";
      file = "hours";
    }
    {
      name = "Variables, for the passes";
      file = "variables";
    }
    {
      name = "A linked list leads a robot home";
      file = "list";
    }
    {
      name = "Poison: is n always less than n + 1?";
      file = "poison";
      status = "error";
    }
    {
      name = "A module LLVM refuses";
      file = "refused";
      status = "error";
    }
    {
      name = "Input: a checksum that sees swapped letters";
      file = "input";
      stdin = "examples/input.stdin";
    }
  ];

  mkPackage =
    pkgs:
    let
      toolchain = toolchainFor pkgs;
      ir = irFor pkgs;
      inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) llvm-ir-texts llvm-ir-workers;
      worker = id: serves: files: variants: {
        inherit id;
        serves = [ serves ];
        variants = map (
          more:
          {
            runtime = "wasm";
            entry = "${id}.js";
            files = [ "${id}.js" ] ++ files;
            policy = "wasm";
          }
          // more
        ) variants;
      };
      source = {
        name = "LLVM IR";
        description = "LLVM's intermediate language, which clang, rustc and others compile to, with its errors as you type. The program runs in your browser as WebAssembly, with a C library; LLVM's interpreter runs it step by step, shows its values and memory, and stops at most undefined behaviour; it has 17 functions of the C library, such as printf, but not scanf. See what passes make of the text, the control flow of each function and the WebAssembly.";
        aliases = [ "llvm" ]; # `ll' is linear logic's.
        extensions = [ ".ll" ];
        inherit outputs;
        inherit (steps) groups;
        inherit (toolchain) version;
        grammar = {
          scopeName = "source.llvm";
          path = "llvm-ir.tmLanguage.json";
        };
        editor = {
          comments.line = ";";
          indentAfter = [ ":" ];
          indentUnit = "  ";
        };
        workers = [
          (worker "lsp" "lsp"
            [
              "ir.wasm"
              "reference.json"
            ]
            [ { } ]
          )
          # The same worker twice: where the browser can suspend a program (JSPI), it asks the reader
          # for a line; elsewhere the page says that it cannot.
          (worker "run" "outputs"
            [
              "llvm.wasm"
              "ir.wasm"
              "c.tar"
              "program.a"
              # Marked lazy: the page fetches it when the first text for a 64-bit machine runs (D189),
              # and again at the next run if the download failed.
              {
                path = "wide.tar";
                lazy = true;
              }
              "config.json"
            ]
            [
              {
                probes = [
                  "exnref"
                  "jspi"
                ];
                features = [ "input" ];
              }
              { probes = [ "exnref" ]; }
            ]
          )
        ];
        examples =
          map (
            e:
            {
              inherit (e) name;
              path = "examples/${e.file}.ll";
              expected = {
                run = "examples/${e.file}.expected";
                interpreter = "examples/${e.file}.steps";
              };
            }
            // lib.intersectAttrs {
              status = null;
              stdin = null;
            } e
          ) examples
          ++ [ (tests.example "ll") ];
        license = "(MIT OR Apache-2.0) AND Apache-2.0 WITH LLVM-exception AND MIT AND BSD-2-Clause AND BSD-3-Clause AND CC0-1.0 AND ISC AND Spencer-94 AND SunPro AND Unicode-DFS-2015 AND Unicode-DFS-2016 AND LicenseRef-Public-Domain";
      };
      config = pkgs.writeText "config.json" (
        builtins.toJSON {
          inherit (toolchain) version;
          passes = lib.listToAttrs (
            map (pass: {
              name = pass.id;
              value = {
                pipeline = pass.pipeline or pass.id;
                on = pass.on or "function";
              };
            }) passes
          );
        }
      );
      src = pkgs.runCommand "playground-llvm-ir-files" { } ''
        mkdir -p $out/examples
        cp ${llvm-ir-workers}/{lsp,run}.js ${llvm-ir-texts}/* $out/
        cp ${toolchain.llvm}/bin/llvm.wasm ${toolchain.files}/c.tar $out/
        cp ${ir.ir}/ir.wasm ${ir.runtime}/{program.a,wide.tar} $out/
        cp ${config} $out/config.json
        cp ${toolchain.licenses}/* $out/
        cp ${pkgs.emscripten}/share/emscripten/LICENSE $out/emscripten.LICENSE
        cp ${root}/examples/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      id = "llvm-ir";
      inherit src source;
    };
in
{
  flake.engines.llvm-ir = cp.mkEngine "llvm-ir" (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      toolchain = toolchainFor pkgs;
      ir = irFor pkgs;
      package = mkPackage pkgs;
      check =
        name: args:
        config.npmTask {
          name = "llvm-ir-${name}";
          full = true;
          files = [ (root + "/${name}.check.ts") ];
          script = "node languages/llvm-ir/${name}.check.ts ${args}";
        };

      # Texts, and what LLVM's own tools for this machine make of them (native.check.ts).
      natively =
        let
          inherit (toolchain) host;
        in
        pkgs.runCommandCC "llvm-ir-native-texts"
          {
            nativeBuildInputs = [
              host.clang
              host.llvm
              pkgs.nodejs_26
            ];
            # clang as it is without nixpkgs' options.
            hardeningDisable = [ "all" ];
          }
          ''
            mkdir $out
            cd $out
            for file in ${root}/native/*.c; do
              name=$(basename $file .c)
              for level in O0 O2; do
                clang -$level -S -emit-llvm $file -o $name.$level.ll
              done
            done
            node ${root}/native/calls.ts > calls.ll
            cp ${root}/native/*.ll ${root}/examples/{hours,variables,list,input}.ll .
            for file in *.ll; do
              name=''${file%.ll}
              clang -Wno-override-module $file -lm -o program
              status=0
              ./program first 'second one' < ${pkgs.writeText "stdin" "-9000000000 2.5 word and\nmore\nlines"} \
                > $name.out || status=$?
              printf '\n%s\n' $status >> $name.out
            done
            rm program
            for name in variables memory.O0 control.O2 vectors; do
              # Read once more, as the package does: LLVM then orders a block's `preds' anew.
              for passes in ${lib.concatMapStringsSep " " (p: p.id) passes}; do
                opt -S -passes="$(sed -n "s/^$passes //p" ${pipelines})" $name.ll \
                  | opt -S -passes=verify -o $name.$passes.opt
              done
              for level in O0 O1 O2 O3; do
                opt -S -$level $name.ll | opt -S -passes=verify -o $name.$level.opt
              done
            done
          '';
      pipelines = pkgs.writeText "pipelines" (
        lib.concatMapStrings (p: "${p.id} ${p.pipeline or p.id}\n") passes
      );
    in
    {
      packages = {
        llvm-ir = package;
        llvm-ir-libraries = ir.libraries;
        llvm-ir-library64 = ir.library64;
        llvm-ir-reader = ir.ir;
        llvm-ir-runtime = ir.runtime;

        llvm-ir-texts =
          pkgs.runCommand "llvm-ir-texts-${toolchain.version}" { nativeBuildInputs = [ pkgs.nodejs_26 ]; }
            ''
              mkdir $out
              node ${root}/reference.ts ${toolchain.src}/llvm/docs/LangRef.md $out/reference.json
              node ${root}/grammar.ts ${toolchain.src}/llvm/lib/AsmParser/LLLexer.cpp \
                $out/reference.json $out/llvm-ir.tmLanguage.json
            '';

        llvm-ir-workers = config.npmTask {
          name = "llvm-ir-workers";
          files = [
            (lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name) root)
            ../../languages/ended.ts
            tests.shared
            ../../languages/expectations.ts
            (lib.fileset.unions (
              map (name: ../../languages/cc + "/${name}.ts") [
                "commands"
                "debug"
                "listing"
                "program"
                "source"
                "tar"
              ]
            ))
            ../../languages/program-module.ts
            ../../languages/wasi.ts
          ];
          script = "node languages/llvm-ir/build.ts $TMPDIR/workers";
          installPhase = "cp -r $TMPDIR/workers $out";
        };
      };

      checks = {
        llvm-ir-conformance = cp.checkLanguage pkgs package {
          invalid.text = "define i32 @main() {\n  ret i64 0\n}\n";
          diagnostic.text = "define i32 @main() {\n  ret i32 %lost\n}\n";
          hover = {
            text = "define i32 @main() {\n  %x = add i32 1, 2\n  ret i32 %x\n}\n";
            line = 1;
            character = 8;
            contains = "returns the sum of its two operands";
          };
          completion = {
            text = "define i32 @main() {\n  %x = getele\n}\n";
            line = 1;
            character = 13;
            label = "getelementptr";
          };
        };
        llvm-ir-input = check "input" "${package}";
        llvm-ir-tests = tests.check config {
          id = "llvm-ir";
          inherit package;
        };
        llvm-ir-behaviour = check "behaviour" "${package}";
        llvm-ir-native = check "native" "${package} ${natively}";
      };
    };
}
