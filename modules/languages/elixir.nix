# The Elixir language package (languages/elixir, docs/plan.md L45): Elixir's own compiler,
# formatter and library on the BEAM of the Erlang package, OTP's own virtual machine. Its
# threads need an isolated frame, so where the browser gives none, the package does not run.
#
#   packages.elixir            the package directory: manifest.json, the workers, the virtual
#                              machine and its archive, the documentation, the grammar and the
#                              examples, with their licences
#   packages.elixir-otp        otp.tar: OTP's kernel, stdlib and compiler, Elixir with Logger,
#                              EEx and ExUnit, and the package's own modules
#   packages.elixir-docs       docs.json: what hover and completion know of Elixir's library
#   packages.elixir-workers, packages.elixir-grammar
#                              the workers, bundled; Shiki's Elixir grammar
#   checks.elixir-conformance  the conformance kit: a diagnostic, hover and completion, every
#                              example, cancellation
#   checks.elixir-input        a line of stdin and arguments reach the program, a run leaves
#                              nothing to the next, lines count from the reader's own first, two
#                              runs at once do not mix (languages/elixir/input.check.ts)
#   checks.elixir-tests        a page's tests: their verdicts, an exception, a loop
#                              (languages/elixir/tests.check.ts)
#
# Two workers (the framework's docs/protocol.md §3):
#   lsp   Elixir's parser, for the errors of syntax as the text changes; its formatter; hover
#         and completion from Elixir's documentation. The compiler waits for a run: it runs a
#         module's body and its macros.
#   run   `run' runs the text as `elixir main.exs' does a script, and lists what the compiler
#         finds, linked to its place; `check' runs a page's tests by ExUnit; `quoted' is its
#         syntax tree.
#
# Licences: Elixir and its grammar are Apache-2.0, with Unicode's data; the rest as in the
# Erlang package.
{
  lib,
  self,
  cp,
  inputs,
  ...
}:
let
  root = ../../languages/elixir;

  outputs = [
    {
      id = "run";
      title = "Output";
      triggers = [ "run" ];
      kinds = [
        "text/x-ansi"
        "application/vnd.playground.diagnostics+json"
      ];
      takes = [
        "stdin"
        "argv"
      ];
      timeoutMs = 60000;
    }
    (tests.output 60000)
    {
      id = "quoted";
      title = "Quoted expression";
      triggers = [ "change" ];
      kinds = [
        "application/vnd.playground.code+json"
        "text/x-ansi"
        "application/vnd.playground.diagnostics+json"
      ];
      timeoutMs = 30000;
    }
  ];

  tests = import ./_tests.nix;

  examples = [
    {
      name = "One vote, three winners";
      file = "votes";
    }
    {
      name = "Four in a row, a board that draws itself";
      file = "structs";
    }
    {
      name = "An auction among processes";
      file = "gen-server";
    }
    {
      name = "Roman numerals, with ExUnit";
      file = "ex-unit";
      # It prints how long it took.
      timed = true;
    }
    {
      name = "Who gives a present to whom, from the input";
      file = "input";
      stdin = "examples/input.stdin";
    }
    {
      name = "A time that is no time: no clause matches";
      file = "no-clause";
      status = "error";
    }
  ];

  elixirFor = pkgs: pkgs.beamMinimal29Packages.elixir_1_20;

  variants = worker: files: [
    {
      runtime = "wasm";
      entry = "${worker}.js";
      files = [
        "${worker}.js"
      ]
      ++ files
      ++ [
        "beam.emu.mjs"
        "beam.wasm"
        "otp.tar"
        "config.json"
      ];
      requires = [ "threads" ];
      policy = "wasm";
    }
  ];

  mkPackage =
    pkgs:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system})
        erlang-beam
        erlang-licenses
        elixir-otp
        elixir-docs
        elixir-grammar
        elixir-workers
        ;
      elixir = elixirFor pkgs;
      inherit (elixir) version;
      source = {
        name = "Elixir";
        description = "Elixir ${lib.versions.majorMinor version} on OTP 29 in your browser: compiled by Elixir's own compiler and run on the BEAM, Erlang's own virtual machine (Popcorn's build), with Logger, EEx and ExUnit. Errors of syntax show as you type, the compiler's other findings on a run. No Mix: no packages and no projects.";
        aliases = [
          "ex"
          "exs"
        ];
        extensions = [
          ".exs"
          ".ex"
        ];
        inherit version outputs;
        grammar = {
          scopeName = "source.elixir";
          path = "elixir.tmLanguage.json";
        };
        editor = {
          comments.line = "#";
          brackets = [
            [
              "{"
              "}"
            ]
            [
              "["
              "]"
            ]
            [
              "("
              ")"
            ]
            [
              "<<"
              ">>"
            ]
          ];
          # Only `"' closes itself: a charlist is written `~c"…"'.
          indentAfter = [
            "do"
            "->"
            "else"
            "after"
            "rescue"
            "catch"
          ];
          indentUnit = "  ";
        };
        workers = [
          {
            id = "lsp";
            serves = [ "lsp" ];
            variants = variants "lsp" [ "docs.json" ];
          }
          {
            id = "run";
            serves = [ "outputs" ];
            # A program that has no input text asks the reader for each line.
            variants = map (v: v // { features = [ "input" ]; }) (variants "run" [ ]);
          }
        ];
        examples =
          map (
            e:
            {
              inherit (e) name;
              path = "examples/${e.file}.exs";
            }
            // lib.optionalAttrs (!(e.timed or false)) { expected = "examples/${e.file}.expected"; }
            // lib.intersectAttrs {
              status = null;
              stdin = null;
            } e
          ) examples
          ++ [ (tests.example "exs") ];
        license = "(MIT OR Apache-2.0) AND Apache-2.0 AND MIT AND Zlib AND BSD-3-Clause AND (BSD-3-Clause WITH PCRE2-exception) AND (Apache-2.0 WITH LLVM-exception) AND BSL-1.0 AND Unicode-3.0 AND SunPro";
      };
      src = pkgs.runCommand "playground-elixir-files" { } ''
        mkdir -p $out
        cp ${elixir-workers}/*.js ${elixir-docs}/docs.json $out/
        cp ${erlang-beam}/beam.{emu.mjs,wasm} ${elixir-otp}/otp.tar $out/
        cp ${elixir-grammar}/elixir.tmLanguage.json $out/
        cp ${(import ./_grammar-notice.nix { inherit pkgs; } [ "elixir" ])} $out/elixir.tmLanguage.LICENSE
        cp ${erlang-licenses}/*.txt $out/
        rm $out/atomvm.LICENSE.txt
        cp ${elixir.src}/LICENSE $out/elixir.LICENSE.txt
        cp ${pkgs.writeText "config.json" (builtins.toJSON { inherit version; })} $out/config.json
        cp -r ${root}/examples $out/examples
      '';
    in
    cp.mkLanguage pkgs {
      id = "elixir";
      inherit src source;
    };
in
{
  flake.engines.elixir = cp.mkEngine "elixir" (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      package = mkPackage pkgs;
      elixir = elixirFor pkgs;
      erlang = pkgs.beamMinimal29Packages.erlang;
    in
    {
      toolchains.elixir.source = "https://github.com/elixir-lang/elixir";

      packages = {
        elixir-otp = import ./_erlang/archive.nix {
          inherit pkgs erlang;
          name = "elixir-otp";
          beam = config.packages.erlang-beam;
          otp = inputs.popcorn-otp;
          sources = ../../languages/erlang/beam;
          applications = map (a: "${elixir}/lib/elixir/lib/${a}") [
            "elixir"
            "logger"
            "eex"
            "ex_unit"
          ];
          tools = [ elixir ];
          compile = ''
            cp ${root}/beam/*.ex .
            ERL_LIBS= elixirc -pa $ebin -o $ebin *.ex
          '';
        };

        elixir-docs = pkgs.runCommand "elixir-docs" { nativeBuildInputs = [ elixir ]; } ''
          mkdir $out
          elixir ${root}/beam/docs.exs $out/docs.json elixir logger eex ex_unit
        '';

        elixir-workers = config.npmTask {
          name = "elixir-workers";
          files =
            map
              (lib.fileset.fileFilter (
                f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name && !lib.hasSuffix ".check.ts" f.name
              ))
              [
                root
                ../../languages/erlang
              ]
            ++ [
              tests.shared
              ../../languages/ended.ts
              ../../languages/own-names.ts
            ];
          script = "node languages/erlang/build.ts $TMPDIR/workers languages/elixir/{lsp,run}.ts";
          installPhase = "cp -r $TMPDIR/workers $out";
        };

        elixir-grammar = config.npmTask {
          name = "elixir-grammar";
          files = [ ../../languages/erlang/grammar.ts ];
          script = "node languages/erlang/grammar.ts $TMPDIR/grammar elixir";
          installPhase = "cp -r $TMPDIR/grammar $out";
        };

        elixir = package;
      };

      checks = {
        elixir-conformance = cp.checkLanguage pkgs package {
          invalid.text = "defmodule A do\n";
          diagnostic.text = "defmodule A do\n";
          definition = {
            text = "defmodule A do\n  def double(n), do: 2 * n\nend\n\nA.double(2)\n";
            line = 4;
            character = 4;
            target = {
              line = 1;
              character = 6;
            };
          };
          hover = {
            text = "Enum.map([1, 2], fn x -> x end)\n";
            line = 0;
            character = 6;
            contains = "map(enumerable, fun)";
          };
          completion = {
            text = "Enum.redu\n";
            line = 0;
            character = 9;
            label = "reduce";
          };
          waits.text = ''
            IO.puts("one")
            Process.sleep(100)
            IO.puts("two")
          '';
        };

        elixir-tests = tests.check config {
          id = "elixir";
          inherit package;
        };

        elixir-input = config.npmTask {
          name = "elixir-input";
          full = true;
          files = [
            (root + "/input.check.ts")
            ../../languages/erlang/input-cases.check.ts
          ];
          script = "node languages/elixir/input.check.ts ${package}";
        };
      };
    };
}
