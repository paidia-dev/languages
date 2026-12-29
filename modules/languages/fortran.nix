# The Fortran language package (languages/fortran; docs/plan.md L54): Flang, LLVM's Fortran compiler,
# in the browser, which compiles the reader's program to WebAssembly, and the program run there.
#
#   engines.fortran pkgs { libraries ? [ ]; sources ? { }; }
#                             the package directory built by `lib.mkLanguage'. `libraries' are
#                             published ones, each the source of one, `sources' the site's own modules by
#                             name (./_libraries.nix); each is compiled here by the same Flang
#                             (languages/fortran/libraries.ts)
#   packages.fortran          that, without any
#   packages.fortran-{flang,flang-libraries,library,licenses}
#                             the toolchain, and its libraries (_fortran/toolchain.nix)
#   packages.fortran-workers  lsp.js, run.js, and names.json, Fortran's own names
#                             (languages/fortran/build.ts, names.ts)
#   packages.fortran-grammar  Shiki's grammar of Fortran's free form with its licence
#   checks.fortran-conformance
#                             the conformance kit: a type error, hover, completion, every example,
#                             cancellation
#   checks.fortran-behaviour  input and arguments, how a failing program says why, every output, hidden
#                             lines, what Flang has not got, programs that run at once and one after
#                             the other, the editor (languages/fortran/behaviour.check.ts)
#   checks.fortran-libraries  a published library and modules of a site's own, in a program and in the
#                             editor; a module with an error stops the build (./_libraries-check.nix)
#
# Two workers (the framework's docs/protocol.md §3), both with the same compiler:
#   lsp   Flang's messages, and what it knows of each name
#   run   `run' (compile, link, run), and what Flang makes on the way, each an output: the syntax
#         tree, its own intermediate language HLFIR, LLVM's IR, the WebAssembly
# Two, not one, so that a program that never ends restarts the runner and not the editor.
#
# One thread, no network; a program's files are in its memory and go with it. A program that reads and
# has no input text asks the reader for each line where the browser can suspend it (JSPI: the first
# variant of `run', which declares `input'); in another it is at the end of its input, and a page with
# the input field says that the input must be typed before Run (the second variant).
#
# To move to a newer Flang: with the C package's LLVM (_cc/toolchain.nix); the patches of
# _fortran/toolchain.nix apply without fuzz or stop the build.
#
# Licences, each shipped beside the files, as the C package has them: Flang, its runtime and webR's
# patches are Apache-2.0 with LLVM's exception, as LLVM is but for a few sources (its regular
# expressions Spencer-94, its Unicode tables and conversions Unicode-DFS-2015 and -2016, libc++'s
# printing of numbers BSL-1.0, MD5 and SHA-1 in the public domain, others BSD, ISC and CC0). The C
# library is MIT, BSD, ISC and CC0 in parts, its mathematics SunPro. The grammar is MIT.
{
  lib,
  self,
  cp,
  ...
}:
let
  id = "fortran";
  root = ../../languages/fortran;
  toolchainFor = pkgs: import ./_fortran/toolchain.nix { inherit pkgs lib; };

  listing =
    { id, title }:
    kind: {
      inherit id title;
      triggers = [ "change" ];
      kinds = [
        kind
        "text/x-ansi"
      ];
      timeoutMs = 60000;
    };
  outputs = [
    {
      id = "run";
      title = "Output";
      triggers = [ "run" ];
      takes = [
        "stdin"
        "argv"
      ];
      kinds = [ "text/x-ansi" ];
      timeoutMs = 60000;
    }
    (listing {
      id = "tree";
      title = "Syntax tree";
    } "application/vnd.playground.tree+json")
    (listing {
      id = "hlfir";
      title = "Flang's IR";
    } "application/vnd.playground.code+json")
    (listing {
      id = "llvm-ir";
      title = "LLVM IR";
    } "application/vnd.playground.code+json")
    (listing {
      id = "wasm";
      title = "WebAssembly";
    } "application/vnd.playground.code+json")
  ];

  examples = [
    {
      name = "Heat spreads through a metal plate";
      file = "heat";
    }
    {
      name = "A wave on a plucked string";
      file = "string";
    }
    {
      name = "How fast a mouse falls, and you";
      file = "falling";
    }
    {
      name = "A matrix tells next week's weather";
      file = "weather";
    }
    {
      name = "Input: a pendulum knows its planet";
      file = "input";
      stdin = "examples/input.stdin";
    }
    {
      name = "Out of bounds: the day after the last";
      file = "bounds";
      status = "error";
    }
  ];

  mkFortranEngine =
    pkgs:
    {
      libraries ? [ ],
      sources ? { },
    }:
    let
      toolchain = toolchainFor pkgs;
      inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) fortran-grammar fortran-workers;
      added = import ./_libraries.nix { inherit lib pkgs; } {
        language = id;
        inherit libraries sources;
        kind = "the source of its modules, as nixpkgs has no set of them to find a name in";
        scripts = [
          ../../languages/cc/commands.ts
          ../../languages/cc/source.ts
          ../../languages/cc/tar.ts
          ../../languages/wasi.ts
          (root + "/compiler.ts")
          (root + "/libraries.ts")
          (root + "/order.ts")
          (root + "/scope.ts")
          (root + "/source.ts")
        ];
        arguments = [
          "${toolchain.flang}/flang.wasm"
          "${toolchain.library}/library.tar"
        ];
      };
      variant = name: files: {
        runtime = "wasm";
        entry = "${name}.js";
        files = [
          "${name}.js"
          "flang.wasm"
          "library.tar"
        ]
        ++ files
        ++ added.files [ ".pack" ];
        policy = "wasm";
      };
      source = {
        name = "Fortran";
        description = "Fortran 2018 and some of 2023, in free form, compiled in your browser by LLVM's Flang ${toolchain.version}, with its errors as you type. The program runs there too: an index outside an array, shapes that do not match and an array that is not allocated end it with a message. Flang has no coarrays and no derived types with length parameters yet, and says so. See the syntax tree, the WebAssembly, and the intermediate code of Flang and of LLVM.";
        aliases = [
          "f90"
          "flang"
        ];
        extensions = [
          ".f90"
          ".f95"
          ".f03"
          ".f08"
          ".f18"
          ".f23"
        ];
        inherit outputs;
        version = "LLVM ${toolchain.version}";
        grammar = {
          scopeName = "source.fortran.free";
          path = "fortran.tmLanguage.json";
        };
        editor = {
          comments.line = "!";
          brackets = [
            [
              "("
              ")"
            ]
            [
              "["
              "]"
            ]
          ];
          quotes = [
            "\""
            "'"
          ];
          indentAfter = [
            "then"
            "else"
          ];
          indentUnit = "  ";
        };
        workers = [
          {
            id = "lsp";
            serves = [ "lsp" ];
            variants = [ (variant "lsp" [ "names.json" ]) ];
          }
          {
            id = "run";
            serves = [ "outputs" ];
            # The same worker twice: where the browser can suspend a program (JSPI), it asks the
            # reader for a line; elsewhere the page says that it cannot.
            variants = [
              (
                variant "run" [ "config.json" ]
                // {
                  probes = [ "jspi" ];
                  features = [ "input" ];
                }
              )
              (variant "run" [ "config.json" ])
            ];
          }
        ];
        examples = map (
          e:
          {
            inherit (e) name;
            path = "examples/${e.file}.f90";
            expected.run = "examples/${e.file}.expected";
          }
          // lib.intersectAttrs {
            status = null;
            stdin = null;
          } e
        ) examples;
        license = "(MIT OR Apache-2.0) AND Apache-2.0 WITH LLVM-exception AND MIT AND BSD-2-Clause AND BSD-3-Clause AND BSL-1.0 AND CC0-1.0 AND ISC AND Spencer-94 AND SunPro AND Unicode-DFS-2015 AND Unicode-DFS-2016 AND LicenseRef-Public-Domain";
      };
      config = pkgs.writeText "config.json" (
        builtins.toJSON {
          inherit (toolchain) version;
        }
      );
      src = pkgs.runCommand "playground-${id}-files" { } ''
        mkdir -p $out/examples
        cp ${toolchain.flang}/flang.wasm ${toolchain.library}/library.tar $out/
        cp -r ${added.built}/. $out/
        cp ${fortran-workers}/{lsp.js,run.js,names.json} $out/
        cp ${config} $out/config.json
        cp ${toolchain.licenses}/* $out/
        cp ${fortran-grammar}/fortran.tmLanguage.json $out/
        cp ${
          (import ./_grammar-notice.nix { inherit pkgs; } [ "fortran-free-form" ])
        } $out/fortran.tmLanguage.LICENSE
        cp ${root + "/examples"}/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs { inherit id src source; }
    // {
      libraries = added.built;
    };
in
{
  flake.engines.${id} = cp.mkEngine id mkFortranEngine;

  perSystem =
    { config, pkgs, ... }:
    let
      package = mkFortranEngine pkgs { };
      toolchain = toolchainFor pkgs;
      # By Milan Curcic and others, BSD-3-Clause: for this check only.
      functional = pkgs.fetchFromGitHub {
        name = "functional-fortran-0.6.1";
        owner = "wavebitscientific";
        repo = "functional-fortran";
        tag = "0.6.1";
        hash = "sha256-qxV2nQILh+adMHyoq9vMTM1ff8xjCEbaoSFoEQEWU/Q=";
      };
    in
    {
      packages = {
        ${id} = package;
        fortran-flang = toolchain.flang;
        fortran-flang-libraries = toolchain.libraries;
        fortran-library = toolchain.library;
        fortran-licenses = toolchain.licenses;

        fortran-grammar = config.npmTask {
          name = "fortran-grammar";
          files = [ (root + "/grammar.ts") ];
          script = "node languages/fortran/grammar.ts $TMPDIR/grammar";
          installPhase = "cp -r $TMPDIR/grammar $out";
        };

        fortran-workers = config.npmTask {
          name = "fortran-workers";
          files = [
            (lib.fileset.fileFilter (
              f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name && !lib.hasSuffix ".check.ts" f.name
            ) root)
            ../../languages/ended.ts
            ../../languages/cc/commands.ts
            ../../languages/cc/debug.ts
            ../../languages/cc/listing.ts
            ../../languages/cc/source.ts
            ../../languages/cc/tar.ts
            ../../languages/wasi.ts
            ../../languages/libraries.ts
            ../../languages/pack.ts
            ../../languages/program-module.ts
          ];
          script = ''
            node languages/fortran/build.ts $TMPDIR/workers
            node languages/fortran/names.ts ${toolchain.src}/flang $TMPDIR/workers/names.json
          '';
          installPhase = "cp -r $TMPDIR/workers $out";
        };
      };

      checks = {
        "${id}-conformance" = cp.checkLanguage pkgs package {
          invalid.text = "program p\n  integer :: = 1\nend program p\n";
          diagnostic.text = "program p\n  implicit none\n  integer :: n\n  n = \"one\"\nend program p\n";
          hover = {
            text = "program p\n  implicit none\n  real, allocatable :: grid(:, :)\n  print *, size(grid)\nend program p\n";
            line = 3;
            character = 17;
            contains = "allocatable";
          };
          completion = {
            text = "program p\n  implicit none\n  integer :: total\n  total = 1\n  print *, to\nend program p\n";
            line = 4;
            character = 13;
            label = "total";
          };
        };
        "${id}-behaviour" = config.npmTask {
          name = "fortran-behaviour";
          full = true;
          files = [ (root + "/behaviour.check.ts") ];
          script = "node languages/fortran/behaviour.check.ts ${package}";
        };
        "${id}-libraries" = import ./_libraries-check.nix { inherit config lib pkgs; } {
          language = id;
          package = self.engines.${id} pkgs {
            libraries = [ functional ];
            sources.mine = root + "/fixtures/mine";
          };
          program = ''
            program p
              use functional, only: arange, foldl
              use heat, only: kelvin
              implicit none
              print "(i0, 2f8.2)", foldl(add, 0, arange(1, 100)), kelvin([0.0, 100.0])
            contains
              pure integer function add(x, y)
                integer, intent(in) :: x, y
                add = x + y
              end function add
            end program p
          '';
          prints = "5050  273.15  373.15\n";
          hover."kelvin([" = "function kelvin(celsius)";
          completion."heat, only: kel" = "kelvin";
          missing = {
            program = "program p\n  use nothere\nend program p\n";
            message = "nothere.mod";
          };
          refused = [
            {
              package = self.engines.${id} pkgs { sources.wrong = root + "/fixtures/wrong.f90"; };
              message = "wrong: Flang does not compile wrong.f90:";
            }
          ];
        };
      };
    };
}
