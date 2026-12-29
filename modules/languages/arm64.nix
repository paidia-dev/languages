# The ARM package (languages/arm64, docs/plan.md L51): assembly for 64-bit ARM processors
# (A64). LLVM's assembler, as WebAssembly, makes the program; the simulator of ASim, Chris
# Terman's assembler and simulator for teaching, runs it.
#
#   engines.arm64 pkgs { id ? ; name ? ; aliases ? }
#       The package directory built by `lib.mkLanguage'.
#   packages.arm64
#       That.
#   packages.arm64-assembler
#       assembler.wasm: LLVM's assembler for A64 and its linking library, called by
#       languages/arm64/assembler.cpp (_arm64/assembler.nix). The first build compiles a part
#       of LLVM: about six minutes on 4 cores.
#   packages.arm64-asim
#       asim.js, ASim as one script without its page (languages/arm64/join.ts), with the faults
#       of its simulator mended (_arm64/asim.patch: docs/plan.md L51 lists them), and its licence.
#   packages.arm64-workers
#       lsp.js and run.js, the two workers bundled.
#   checks.arm64-tests
#       The verdicts on a page's tests (languages/arm64/tests.check.ts, L92).
#   checks.arm64-conformance
#       The conformance kit: a diagnostic, hover, completion, a definition, every example.
#   checks.arm64-behaviour
#       What the kit does not ask (languages/arm64/check.ts): the five outputs, input, the
#       calls of Linux, each way a program stops, runs at the same time, the messages, the
#       help and the colours.
#   checks.arm64-reference
#       Programs, refused statements and two words of every kind of instruction that runs,
#       against what LLVM's tools and the emulator Unicorn gave (languages/arm64/reference.ts;
#       reference.py made it, and says how to for another LLVM or ASim).
#   checks.arm64-asim-tests
#       ASim's own test programs (languages/arm64/asim-tests.ts).
#
# Two workers, both with assembler.wasm: `lsp' assembles as the reader types and never runs the
# program; `run' runs it in asim.js, so that a program costs the editor nothing.
#
# What is pinned and why: ASim at a commit of 2026-06-10, its newest, by its hash; it has no
# releases. Its documentation of the processor (`docs/', by Arm) is neither copied nor shipped.
# LLVM is the C package's release (_cc/toolchain.nix).
#
# Licences: ASim is MIT (its LICENSE; the `ISC' of its package.json is npm's default). LLVM is
# Apache-2.0 with LLVM's exception, BSD in one file and the public domain in another (MD5); the C
# library MIT, BSD and CC0 in parts. Each is shipped beside the files. The help texts and the
# grammar are this package's.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/arm64;
  tests = import ./_tests.nix;

  revision = "9fd91a6c76c98207645c89e8c6dcb516227c6b12";

  # Twice the 20 s after which the run worker stops a program by itself (MAX_MS), and more.
  runLimit = 45000;

  outputs = [
    {
      id = "run";
      title = "Output";
      triggers = [ "run" ];
      takes = [ "stdin" ];
      kinds = [
        "text/x-ansi"
        "application/vnd.playground.diagnostics+json"
        "application/vnd.playground.verdicts+json"
      ];
      timeoutMs = runLimit;
    }
    {
      id = "registers";
      title = "Registers";
      triggers = [ "run" ];
      kinds = [
        "text/x-ansi"
        "application/vnd.playground.table+json"
      ];
      timeoutMs = runLimit;
    }
    {
      id = "memory";
      title = "Memory";
      triggers = [ "run" ];
      kinds = [
        "text/x-ansi"
        "text/plain"
        "application/vnd.playground.table+json"
      ];
      timeoutMs = runLimit;
    }
    {
      id = "steps";
      title = "Steps";
      triggers = [ "demand" ];
      kinds = [
        "text/x-ansi"
        "text/plain"
        "application/vnd.playground.state+json"
        "application/vnd.playground.trace+json"
      ];
      timeoutMs = runLimit;
    }
    {
      id = "listing";
      title = "Machine code";
      triggers = [ "change" ];
      kinds = [
        "text/x-ansi"
        "application/vnd.playground.code+json"
      ];
      timeoutMs = 10000;
    }
    (tests.output runLimit)
  ];

  toolchainFor = pkgs: import ./_arm64/assembler.nix { inherit pkgs lib; };

  # What the manifest says, without hashes and sizes.
  sourceFor = pkgs: {
    name = "ARM assembly (A64)";
    version = "LLVM ${(toolchainFor pkgs).version}, ASim 2026-06-10";
    description = "Assembly for 64-bit ARM processors, in the GNU syntax: assembled by LLVM, run by ASim, a simulator made for teaching. It has the integer instructions, loads, stores and branches of A64, without floating point, vectors and atomics. Of Linux there are the calls `read`, `write` and `exit` (`svc #0`, the number in `x8`); ASim's own console prints with `msr console, x0` and reads a key with `mrs x0, console`, and `hlt #0` ends a program too.";
    aliases = [
      "aarch64"
      "a64"
      "asim"
    ];
    extensions = [
      ".s"
      ".asm"
    ];
    grammar = {
      scopeName = "source.arm64";
      path = "arm64.tmLanguage.json";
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
          "["
          "]"
        ]
        [
          "("
          ")"
        ]
      ];
      quotes = [
        "\""
        "'"
      ];
      indentAfter = [ ":" ];
      indentUnit = "        ";
      wordChars = ".$";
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
              "assembler.wasm"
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
              "assembler.wasm"
              "asim.js"
            ];
            policy = "wasm";
            # `mrs x0, console' and Linux's `read' ask the reader for a line.
            features = [ "input" ];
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
            path = "examples/${e.file}.s";
            expected = "examples/${e.file}.expected";
          }
          // lib.intersectAttrs {
            status = null;
            stdin = null;
          } e
        )
        [
          {
            name = "Hello, world";
            file = "hello";
          }
          {
            name = "Hello, world, by Linux's calls";
            file = "linux-hello";
          }
          {
            name = "Recursion and a stack";
            file = "factorial";
          }
          {
            name = "Sorting in memory, checked";
            file = "sort";
          }
          {
            name = "Input";
            file = "input";
            stdin = "examples/input.stdin";
          }
          {
            name = "Lines of input, by Linux's calls";
            file = "linux-read";
            stdin = "examples/linux-read.stdin";
          }
          {
            name = "A load outside the memory";
            file = "outside";
            status = "error";
          }
        ]
      ++ [ (tests.example "s") ];
    license = "(MIT OR Apache-2.0) AND MIT AND Apache-2.0 WITH LLVM-exception AND BSD-2-Clause AND CC0-1.0 AND LicenseRef-Public-Domain";
  };

  mkArm64Engine =
    pkgs: _args:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system}) arm64-asim arm64-workers;
      toolchain = toolchainFor pkgs;
      src = pkgs.runCommand "playground-arm64-files" { } ''
        mkdir -p $out/examples
        cp ${arm64-workers}/{lsp,run}.js $out/
        cp ${arm64-asim}/* $out/
        cp ${toolchain.assembler}/* ${toolchain.licenses}/* $out/
        cp ${root}/arm64.tmLanguage.json $out/
        cp ${root}/examples/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      id = "arm64";
      inherit src;
      source = sourceFor pkgs;
    };
in
{
  # What flakeModules.default calls for `paidia.languages.arm64'.
  flake.engines.arm64 = cp.mkEngine "arm64" mkArm64Engine;

  perSystem =
    { config, pkgs, ... }:
    let
      arm64 = mkArm64Engine pkgs { };

      asim = pkgs.applyPatches {
        name = "asim";
        src = pkgs.fetchFromGitHub {
          owner = "computation-structures";
          repo = "asim";
          rev = revision;
          hash = "sha256-Y3VZNL7vqPxrTzKLKdZekZCQE71/JaphEcpgezrsFCs=";
        };
        patches = [ ./_arm64/asim.patch ];
      };

      files = map (f: root + "/${f}");
      # The assembler and the machine, for the checks that call them directly.
      machine = [
        "asim.ts"
        "assembler.ts"
        "forms.ts"
        "instructions.ts"
        "machine.ts"
        "messages.ts"
        "scan.ts"
      ];
    in
    {
      toolchains.asim = {
        source = "https://github.com/computation-structures/asim";
        languages = [ "arm64" ];
        version = revision;
        branch = "main";
      };

      packages = {
        inherit arm64;
        arm64-assembler = (toolchainFor pkgs).assembler;

        arm64-asim = config.npmTask {
          name = "arm64-asim";
          files = files [ "join.ts" ];
          script = "node languages/arm64/join.ts ${asim} $TMPDIR/asim.js";
          installPhase = ''
            mkdir $out
            cp $TMPDIR/asim.js $out/
            cp ${asim}/LICENSE $out/asim.LICENSE.txt
          '';
        };

        arm64-workers = config.npmTask {
          name = "arm64-workers";
          files =
            files [
              "asim.ts"
              "assembler.ts"
              "build.ts"
              "execute.ts"
              "forms.ts"
              "instructions.ts"
              "load.ts"
              "lsp.ts"
              "machine.ts"
              "messages.ts"
              "run.ts"
              "scan.ts"
              "show.ts"
              "steps.ts"
              "state.ts"
            ]
            ++ [
              tests.shared
              ../../languages/expectations.ts
              ../../languages/assembled.ts
              ../../languages/ended.ts
              ../../languages/last-run.ts
              ../../languages/steps.ts
              ../../languages/steps-memory.ts
              ../../languages/steps-values.ts
              ../../languages/trace.ts
            ];
          script = "node languages/arm64/build.ts $TMPDIR/workers";
          installPhase = "cp -r $TMPDIR/workers $out";
        };
      };

      checks = {
        arm64-conformance = cp.checkLanguage pkgs arm64 {
          invalid.text = "mov x0, #1\nfadd d0, d1, d2\nhlt #0\n";
          diagnostic.text = "mov x0, #1\nfadd d0, d1, d2\nhlt #0\n";
          hover = {
            text = "udiv x0, x1, x2\nhlt #0\n";
            line = 0;
            character = 2;
            contains = "A division by 0 gives 0";
          };
          completion = {
            text = "ldrs\n";
            line = 0;
            character = 4;
            label = "ldrsw";
          };
          definition = {
            text = "b done\nnop\ndone: hlt #0\n";
            line = 0;
            character = 3;
            target = {
              line = 2;
              character = 0;
            };
          };
        };

        arm64-tests = tests.check config {
          id = "arm64";
          package = arm64;
        };

        arm64-behaviour = config.npmTask {
          name = "arm64-behaviour";
          full = true;
          files =
            files (
              machine
              ++ [
                "check.ts"
                "execute.ts"
                "reference.jsonl"
              ]
            )
            ++ [
              ../../languages/steps.ts
              ../../languages/steps-memory.ts
              ../../languages/steps-values.ts
              ../../languages/trace.ts
            ];
          script = "node languages/arm64/check.ts ${arm64}";
        };

        arm64-reference = config.npmTask {
          name = "arm64-reference";
          files = files (
            machine
            ++ [
              "reference.jsonl"
              "reference.ts"
            ]
          );
          script = "node languages/arm64/reference.ts ${arm64}";
        };

        arm64-asim-tests = config.npmTask {
          name = "arm64-asim-tests";
          files = files (machine ++ [ "asim-tests.ts" ]);
          script = "node languages/arm64/asim-tests.ts ${arm64} ${asim}/tests";
        };
      };
    };
}
