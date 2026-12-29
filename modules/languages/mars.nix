# The RISC-V and the MIPS package (languages/mars, docs/plan.md L49): assembly, run by the
# simulators made for teaching it, RARS and MARS. MARS came first, and RARS is made from it, so
# the packages share all but a dialect (languages/mars/riscv.ts, mips.ts).
#
#   engines.riscv, engines.mips pkgs { id ? ; name ? ; aliases ? }
#       The package directory built by `lib.mkLanguage'.
#   packages.riscv, packages.mips
#       Those.
#   packages.rars-simulator, packages.mars-simulator
#       simulator.js: the simulator, compiled from Java to JavaScript, and the licences of what
#       is in it (_mars/simulators.nix).
#   packages.mars-workers
#       lsp.js and run.js, the two workers of both packages, bundled.
#   checks.<id>-tests
#       The verdicts on a page's tests (languages/mars/tests.check.ts, L92).
#   checks.<id>-conformance
#       The conformance kit: a diagnostic, hover, completion, a definition, every example.
#   checks.<id>-behaviour
#       What the kit does not ask (languages/mars/check.ts): the five outputs, input, every
#       system call, each way a program ends, runs at the same time and one after the other, the
#       messages, the help and the colours.
#   checks.<id>-reference
#       Every form of every instruction on edge values, against what LLVM's assembler and the
#       emulator QEMU gave (languages/mars/reference.ts, which also says how to make it anew).
#
# Two workers, both with simulator.js: `lsp' assembles as the reader types and never runs the
# program; `run' runs it, so that a program costs the editor nothing. JavaScript and no
# WebAssembly: TeaVM's WebAssembly is one and a half times as fast, but browsers refuse the
# module it makes of MARS.
#
# Licences: RARS, MARS and RARS's JSoftFloat are MIT; what TeaVM adds of Java's library is
# Apache-2.0, with data of Unicode's. Each is shipped beside the files. The help texts on
# instructions are the simulators' own, the rest and the grammars this package's.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/mars;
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
        "text/plain"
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

  example = name: file: { inherit name file; };
  fault = name: file: example name file // { status = "error"; };

  languages = {
    riscv = {
      name = "RISC-V assembly";
      simulator = "rars";
      version = "RARS 1.6, 2026-11-10";
      description = "Assembly for RISC-V processors, assembled and run by RARS, a simulator made for teaching: RV32 or, if the program says `.attribute arch, \"rv64gc\"`, RV64, with multiplication, atomics, single and double precision and the common bit instructions. `ecall` calls the system, with the number in `a7`: it prints, and reads the input. There are no files, no display and no interrupts.";
      aliases = [
        "rv32"
        "rv64"
        "rars"
      ];
      examples = [
        (example "A search that needs four looks" "search")
        (example "Recursion and the stack: how large is the lake?" "lake")
        (example "A photo turned by 90 degrees" "turn")
        (example "Floating point: a ball bounces" "bounce")
        (
          example "Input: which letter comes most often?" "input"
          // {
            stdin = "examples/input.stdin";
          }
        )
        (example "64 bits: the metres of a light-year" "wide")
        (fault "A load from nowhere: the end of a chain" "outside")
      ];
      wordChars = ".%";
      probes = {
        diagnostic.text = "li t0, 1\nld t1, 0(sp)\n";
        hover = {
          text = "mulh t0, t1, t2\n";
          line = 0;
          character = 2;
          contains = "upper half";
        };
        completion = {
          text = "fmadd\n";
          line = 0;
          character = 5;
          label = "fmadd.d";
        };
      };
    };

    mips = {
      name = "MIPS assembly";
      simulator = "mars";
      version = "MARS 4.5, 2026-11-10";
      description = "Assembly for 32-bit MIPS processors, assembled and run by MARS, a simulator made for teaching, with its pseudo-instructions, and single and double precision. `syscall` calls the system, with the number in `$v0`: it prints, and reads the input. `.set noreorder` gives branches their delay slots. There are no files and no display.";
      aliases = [
        "mips32"
        "mars"
      ];
      examples = [
        (example "The stack turns binary digits round" "binary")
        (example "Recursion: the same from both ends?" "palindrome")
        (example "A noisy thermometer, made calm" "smooth")
        (example "Floating point: when can you drink the coffee?" "coffee")
        (
          example "Input: how long does the speech take?" "input"
          // {
            stdin = "examples/input.stdin";
          }
        )
        (example "Delay slots: a countdown" "delay")
        (fault "A sum that does not fit: views of a video" "overflow")
      ];
      wordChars = ".$%";
      probes = {
        diagnostic.text = "li $t0, 1\nld2 $t1, 0($sp)\n";
        hover = {
          text = "bgezal $t0, main\n";
          line = 0;
          character = 2;
          contains = "saves the return address";
        };
        completion = {
          text = "cvt\n";
          line = 0;
          character = 3;
          label = "cvt.s.w";
        };
      };
    };
  };

  # What the manifest says, without hashes and sizes.
  sourceFor =
    id:
    let
      language = languages.${id};
      variant = entry: files: {
        runtime = "js";
        inherit entry;
        files = [
          entry
          "simulator.js"
          "config.json"
        ]
        ++ files;
        policy = "plain";
      };
    in
    {
      inherit (language)
        name
        version
        description
        aliases
        ;
      inherit outputs;
      inherit (steps) groups;
      extensions = [
        ".s"
        ".asm"
      ];
      grammar = {
        scopeName = "source.${id}";
        path = "${id}.tmLanguage.json";
      };
      editor = {
        comments.line = "#";
        brackets = [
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
        inherit (language) wordChars;
      };
      workers = [
        {
          id = "lsp";
          serves = [ "lsp" ];
          variants = [ (variant "lsp.js" [ ]) ];
        }
        {
          id = "run";
          serves = [ "outputs" ];
          # The calls that read ask the reader for a line.
          variants = [ (variant "run.js" [ ] // { features = [ "input" ]; }) ];
        }
      ];
      examples =
        map (
          { name, file, ... }@example:
          {
            inherit name;
            path = "examples/${file}.s";
            expected = "examples/${file}.expected";
          }
          // lib.intersectAttrs {
            status = null;
            stdin = null;
          } example
        ) language.examples
        ++ [ (tests.example "s") ];
      license = "(MIT OR Apache-2.0) AND MIT AND Apache-2.0 AND Unicode-3.0";
    };

  mkEngine =
    id: pkgs: _args:
    let
      packages = self.packages.${pkgs.stdenv.hostPlatform.system};
      config = builtins.toJSON {
        dialect = id;
      };
    in
    cp.mkLanguage pkgs {
      inherit id;
      src = pkgs.runCommand "playground-${id}-files" { } ''
        mkdir -p $out/examples
        cp ${packages.mars-workers}/{lsp,run}.js $out/
        cp ${packages."${languages.${id}.simulator}-simulator"}/* $out/
        cp ${pkgs.writeText "${id}-config.json" config} $out/config.json
        cp ${root}/${id}.tmLanguage.json $out/
        cp ${root}/examples/${id}/* $out/examples/
      '';
      source = sourceFor id;
    };

  ids = builtins.attrNames languages;
in
{
  # What flakeModules.default calls for `paidia.languages.riscv' and `.mips'.
  flake.engines = lib.genAttrs ids (id: cp.mkEngine id (mkEngine id));

  perSystem =
    { config, pkgs, ... }:
    let
      packages = lib.genAttrs ids (id: mkEngine id pkgs { });
      simulators = pkgs.callPackage ./_mars/simulators.nix { };
      files = map (f: root + "/${f}");
      # All but the workers, for the checks that call the simulator directly.
      parts = [
        "assemble.ts"
        "dialect.ts"
        "dialects.ts"
        "execute.ts"
        "help.ts"
        "memory.ts"
        "messages.ts"
        "mips.ts"
        "program.ts"
        "riscv.ts"
        "scan.ts"
        "show.ts"
        "simulator.ts"
      ];
      check =
        id: name: script: more:
        config.npmTask {
          name = "${id}-${name}";
          full = true;
          files = files (parts ++ [ "${script}.ts" ] ++ more) ++ [
            ../../languages/ended.ts
            ../../languages/steps.ts
            ../../languages/steps-memory.ts
            ../../languages/steps-values.ts
            ../../languages/trace.ts
          ];
          script = "node languages/mars/${script}.ts ${packages.${id}}";
        };
    in
    {
      toolchains.rars = {
        source = "https://github.com/Specy/rars";
        languages = [ "riscv" ];
        version = simulators.rars.rev;
        branch = "master";
      };
      toolchains.mars = {
        source = "https://github.com/Specy/mars";
        languages = [ "mips" ];
        version = simulators.mars.rev;
        branch = "main";
      };
      toolchains.teavm-js = {
        source = "https://github.com/konsoletyper/teavm";
        languages = [
          "riscv"
          "mips"
        ];
        version = simulators.teavmVersion;
        tag = "*";
      };

      packages = packages // {
        rars-simulator = simulators.rars;
        mars-simulator = simulators.mars;
        mars-workers = config.npmTask {
          name = "mars-workers";
          files =
            files (
              parts
              ++ [
                "build.ts"
                "lsp.ts"
                "run.ts"
                "steps.ts"
                "state.ts"
              ]
            )
            ++ [
              ../../languages/ended.ts
              ../../languages/last-run.ts
              ../../languages/steps.ts
              ../../languages/steps-memory.ts
              ../../languages/steps-values.ts
              ../../languages/trace.ts
              tests.shared
              ../../languages/expectations.ts
            ];
          script = "node languages/mars/build.ts $TMPDIR/workers";
          installPhase = "cp -r $TMPDIR/workers $out";
        };
      };

      checks = lib.concatMapAttrs (id: package: {
        "${id}-conformance" = cp.checkLanguage pkgs package (
          languages.${id}.probes
          // {
            invalid = languages.${id}.probes.diagnostic;
            definition = {
              text = "j done\nnop\ndone: nop\n";
              line = 0;
              character = 3;
              target = {
                line = 2;
                character = 0;
              };
            };
          }
        );
        "${id}-tests" = tests.check config {
          inherit id package;
          directory = "mars";
          arguments = id;
        };
        "${id}-behaviour" = check id "behaviour" "check" [ ];
        "${id}-reference" = check id "reference" "reference" [
          "reference-items.ts"
          "reference-${id}.jsonl"
        ];
      }) packages;
    };
}
