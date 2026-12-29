# The two packages for x86-64 assembly (languages/x86-64, docs/plan.md L50): `x86-64' in NASM's
# syntax, assembled by NASM, and `x86-64-gas' in the GNU syntax, AT&T's or Intel's operands,
# assembled by LLVM. Both link with LLVM's JITLink and run the program for Linux in Blink, an
# emulator. They share their workers and differ in manifest, assembler, grammar and examples.
#
#   engines.x86-64, engines.x86-64-gas pkgs { id ? ; name ? ; aliases ? }
#       A package directory built by `lib.mkLanguage'.
#   packages.x86-64, packages.x86-64-gas
#       Those.
#   packages.x86-64-blink
#       blink.js and blink.wasm (_x86-64/blink.nix).
#   packages.x86-64-nasm
#       nasm.js and nasm.wasm (_x86-64/nasm.nix).
#   packages.x86-64-assembler, packages.x86-64-linker
#       assembler.wasm and linker.wasm, of LLVM (_x86-64/llvm.nix). The first build compiles a
#       part of LLVM: about six minutes on 4 cores.
#   packages.x86-64-workers
#       lsp.js and run.js, the two workers bundled.
#   checks.<id>-tests
#       The verdicts on a page's tests (languages/x86-64/tests.check.ts, L92).
#   checks.<id>-conformance
#       The conformance kit: a diagnostic, hover, completion, a definition, every example.
#   checks.x86-64-behaviour
#       What the kit does not ask, of both packages (languages/x86-64/check.ts): the five
#       outputs, input and arguments, each way a program stops, runs at the same time, the
#       messages, the help and the colours.
#   checks.x86-64-reference
#       Every instruction that Blink runs, on values at the edges, against what a processor gave
#       (languages/x86-64/reference.ts, which says how to make the reference again); and the
#       bytes of the two assemblers against each other.
#
# Two workers, both with the assembler: `lsp' assembles as the reader types and never runs the
# program; `run' runs it in blink.wasm, so that a program costs the editor nothing.
#
# Licences: Blink is ISC, its reader of instructions Apache-2.0 (from Intel's Xed); NASM
# BSD-2-Clause, with zlib; LLVM Apache-2.0 with LLVM's exception, and BSD in one file; the C
# libraries MIT, BSD and CC0 in parts; Emscripten MIT or NCSA. Each is shipped beside the files.
# The help texts and the grammars are these packages' own.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/x86-64;
  steps = import ./_steps.nix;
  tests = import ./_tests.nix;

  # Twice the 20 s after which the run worker stops a program by itself (MAX_MS), and more.
  runLimit = 45000;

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
        "application/vnd.playground.diagnostics+json"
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
    (steps.output { timeoutMs = runLimit; })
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

  partsFor = pkgs: {
    blink = import ./_x86-64/blink.nix { inherit pkgs lib; };
    llvm = import ./_x86-64/llvm.nix { inherit pkgs lib; };
    nasm = import ./_x86-64/nasm.nix { inherit pkgs; };
  };

  machine = "It has the instructions up to AVX2, without MMX, AES and SHA; the calls of Linux for input, output, memory and time, files in memory, and no threads, no other process and no network.";

  # What is one package's own.
  languages = {
    x86-64 = {
      syntax = "nasm";
      name = "x86-64 assembly (NASM)";
      version = { blink, nasm, ... }: "NASM ${nasm.version}, Blink ${blink.version}";
      description = "Assembly for 64-bit Intel and AMD processors in NASM's syntax: assembled by NASM, and run as a program for Linux by the emulator Blink. ${machine}";
      aliases = [
        "nasm"
        "asm"
        "amd64"
        "x64"
      ];
      extensions = [
        ".asm"
        ".nasm"
      ];
      grammar = "nasm.tmLanguage.json";
      comments.line = ";";
      wordChars = ".$?@%";
      tools = [
        "nasm.js"
        "nasm.wasm"
        "linker.wasm"
      ];
      copyTools =
        { llvm, nasm, ... }: "cp ${nasm.module}/* ${nasm.licenses}/* ${llvm.linker}/linker.wasm $out/";
      license = "(MIT OR Apache-2.0) AND ISC AND Apache-2.0 AND BSD-2-Clause AND Zlib AND Apache-2.0 WITH LLVM-exception AND MIT AND CC0-1.0";
      examples = [
        {
          name = "Your weight on eight planets at once, with AVX";
          file = "planets";
        }
        {
          name = "A function that asks itself: ways up the stairs";
          file = "stairs";
        }
        {
          name = "Three damaged messages make a whole one";
          file = "majority";
        }
        {
          name = "Input: the bytes of what you type";
          file = "input";
          stdin = "examples/input.stdin";
        }
        {
          name = "A division that fails: the weeks of 100 days";
          file = "division";
          status = "error";
        }
      ];
      exampleDir = "nasm";
      exampleSuffix = "asm";
      checks = {
        invalid.text = "global _start\n_start: mov eax, 60\n move ebx, 1\n syscall\n";
        diagnostic.text = "global _start\n_start: mov eax, 60\n move ebx, 1\n syscall\n";
        hover = {
          text = "_start: imul eax, ebx\n";
          line = 0;
          character = 10;
          contains = "with a sign, the low half";
        };
        completion = {
          text = "_start: cmovn\n";
          line = 0;
          character = 13;
          label = "cmovne";
        };
        definition = {
          text = "_start: jmp .done\n nop\n.done: ret\n";
          line = 0;
          character = 14;
          target = {
            line = 2;
            character = 0;
          };
        };
      };
    };

    x86-64-gas = {
      syntax = "gnu";
      name = "x86-64 assembly (GNU syntax)";
      version = { blink, llvm, ... }: "LLVM ${llvm.version}, Blink ${blink.version}";
      description = "Assembly for 64-bit Intel and AMD processors in the GNU syntax, as gcc and clang write it, with the operands in AT&T's order or, after .intel_syntax noprefix, in Intel's: assembled by LLVM, and run as a program for Linux by the emulator Blink. A text with main in place of _start runs too. ${machine}";
      aliases = [
        "gas"
        "att"
      ];
      extensions = [
        ".s"
        ".S"
      ];
      grammar = "gas.tmLanguage.json";
      comments = {
        line = "#";
        block = [
          "/*"
          "*/"
        ];
      };
      wordChars = ".$%";
      tools = [ "assembler.wasm" ];
      copyTools = { llvm, ... }: "cp ${llvm.assembler}/assembler.wasm $out/";
      license = "(MIT OR Apache-2.0) AND ISC AND Apache-2.0 AND Apache-2.0 WITH LLVM-exception AND BSD-2-Clause AND MIT AND CC0-1.0";
      examples = [
        {
          name = "One instruction turns a word around";
          file = "backwards";
        }
        {
          name = "What gcc makes of a function in C";
          file = "compiled";
          # Its result is the status.
          status = "error";
        }
        {
          name = "A function that calls itself draws a ruler";
          file = "ruler";
        }
        {
          name = "Macros: the assembler measures a well";
          file = "macros";
        }
        {
          name = "Four prices at a time, with SSE";
          file = "vectors";
        }
        {
          name = "Input: a telegram";
          file = "input";
          stdin = "examples/input.stdin";
        }
        {
          name = "A read outside the memory: a value for an address";
          file = "outside";
          status = "error";
        }
      ];
      exampleDir = "gas";
      exampleSuffix = "s";
      checks = {
        invalid.text = ".globl _start\n_start: movl $60, %eax\n move $1, %ebx\n syscall\n";
        diagnostic.text = ".globl _start\n_start: movl $60, %eax\n move $1, %ebx\n syscall\n";
        hover = {
          text = "_start: imulq %rax, %rbx\n";
          line = 0;
          character = 10;
          contains = "imulq b, a";
        };
        completion = {
          text = "_start: cmovn\n";
          line = 0;
          character = 13;
          label = "cmovne";
        };
        definition = {
          text = "_start: jmp .L1\n nop\n.L1: ret\n";
          line = 0;
          character = 14;
          target = {
            line = 2;
            character = 0;
          };
        };
      };
    };
  };

  # What the manifest says, without hashes and sizes.
  sourceFor = parts: id: language: {
    inherit (language)
      name
      description
      aliases
      extensions
      license
      ;
    version = language.version parts;
    grammar = {
      scopeName = "source.${id}";
      path = language.grammar;
    };
    editor = {
      inherit (language) comments wordChars;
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
              "config.json"
            ]
            ++ language.tools;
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
              "blink.js"
              "blink.wasm"
            ]
            ++ language.tools;
            policy = "wasm";
            # Linux's `read' asks the reader for a line.
            features = [ "input" ];
          }
        ];
      }
    ];
    inherit outputs;
    inherit (steps) groups;
    examples =
      map (
        e:
        {
          inherit (e) name;
          path = "examples/${e.file}.${language.exampleSuffix}";
          expected = "examples/${e.file}.expected";
        }
        // lib.intersectAttrs {
          status = null;
          stdin = null;
        } e
      ) language.examples
      ++ [ (tests.example language.exampleSuffix) ];
  };

  mkPackage =
    id: language: pkgs: _args:
    let
      parts = partsFor pkgs;
      inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) x86-64-workers;
      src = pkgs.runCommand "playground-${id}-files" { } ''
        mkdir -p $out/examples
        cp ${x86-64-workers}/{lsp,run}.js $out/
        cp ${parts.blink.module}/* ${parts.blink.licenses}/* ${parts.llvm.licenses}/* $out/
        ${language.copyTools parts}
        cp ${
          pkgs.writeText "${id}-config.json" (
            builtins.toJSON {
              inherit (language) syntax;
            }
          )
        } $out/config.json
        cp ${root}/${language.grammar} $out/
        cp ${root}/examples/${language.exampleDir}/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      inherit id src;
      source = sourceFor parts id language;
    };
in
{
  # What flakeModules.default calls for `paidia.languages.x86-64' and `x86-64-gas'.
  flake.engines = lib.mapAttrs (id: language: cp.mkEngine id (mkPackage id language)) languages;

  perSystem =
    { config, pkgs, ... }:
    let
      parts = partsFor pkgs;
      packages = lib.mapAttrs (id: language: mkPackage id language pkgs { }) languages;

      # Everything of both packages but their tests.
      code = lib.fileset.unions [
        (lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name) root)
        ../../languages/assembled.ts
        ../../languages/ended.ts
        ../../languages/last-run.ts
        ../../languages/steps.ts
        ../../languages/steps-memory.ts
        ../../languages/steps-values.ts
        ../../languages/trace.ts
      ];
    in
    {
      toolchains.nasm = {
        source = "https://github.com/netwide-assembler/nasm";
        languages = [ "x86-64" ];
        version = parts.nasm.version;
        tag = "nasm-*";
      };
      toolchains.blink = {
        source = "https://github.com/jart/blink";
        languages = [
          "x86-64"
          "x86-64-gas"
        ];
        version = parts.blink.version;
        branch = "master";
      };

      packages = packages // {
        x86-64-assembler = parts.llvm.assembler;
        x86-64-blink = parts.blink.module;
        x86-64-linker = parts.llvm.linker;
        x86-64-nasm = parts.nasm.module;
        x86-64-workers = config.npmTask {
          name = "x86-64-workers";
          files = [
            (lib.fileset.difference code (
              lib.fileset.unions (
                map (f: root + "/${f}") [
                  "check.ts"
                  "package.ts"
                  "reference.ts"
                  "reference-program.ts"
                ]
              )
            ))
            tests.shared
            ../../languages/expectations.ts
          ];
          script = "node languages/x86-64/build.ts $TMPDIR/workers";
          installPhase = "cp -r $TMPDIR/workers $out";
        };
      };

      checks =
        lib.concatMapAttrs (id: package: {
          "${id}-conformance" = cp.checkLanguage pkgs package languages.${id}.checks;
          "${id}-tests" = tests.check config {
            inherit id package;
            directory = "x86-64";
            arguments = languages.${id}.syntax;
          };
        }) packages
        // {
          x86-64-behaviour = config.npmTask {
            name = "x86-64-behaviour";
            full = true;
            files = [ code ];
            script = "node languages/x86-64/check.ts ${packages.x86-64} ${packages.x86-64-gas}";
          };
          x86-64-reference = config.npmTask {
            name = "x86-64-reference";
            files = [
              code
              (root + "/reference.txt")
            ];
            script = "node languages/x86-64/reference.ts ${packages.x86-64} ${packages.x86-64-gas} ${parts.nasm.src}/x86/insns.dat";
          };
        };
    };
}
