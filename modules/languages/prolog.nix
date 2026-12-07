# The Prolog language package (languages/prolog, the framework's docs/plan.md D43):
#
#   packages.prolog           the package directory: manifest.json, the two
#                             workers, SWI-Prolog's WebAssembly build, the
#                             grammar and the examples, with their licences
#   packages.prolog-workers   lsp.js and run.js, the two workers bundled
#   packages.prolog-swipl     the files of the swipl-wasm npm package that the
#                             workers load: swipl-web.js, .wasm and .data
#   packages.prolog-grammar   the grammar, from Shiki
#   checks.prolog-conformance the conformance kit: a diagnostic, hover and
#                             completion, every example, cancellation
#   checks.prolog-examples    the examples alone
#   checks.prolog-input       a stdin line and an argument reach the program
#                             (languages/prolog/input.check.ts)
#
# Two workers (the framework's docs/protocol.md §3), each a fresh SWI-Prolog per request, from
# the same files:
#   lsp   consults the document with only its declarations executed:
#         diagnostics, hover and completion.
#   run   consults it for real, then answers each `?- Goal.` of the document;
#         and, on demand, the proof of the query at the cursor.
# Two, not one, so that a program that never ends restarts the runner and not
# the editor's diagnostics. Both run `runner.pl` (embedded in the scripts).
#
# Pinned: swipl-wasm 8.3.1 (SWI-Prolog 10.1.21), the npm tarball by its
# integrity hash. It is the single-threaded build: no threads, no
# SharedArrayBuffer, no JSPI, no network (D43). SWI-Prolog is BSD-2-Clause,
# its libraries (clpfd and the like) are BSD-2-Clause too, and `license/0`
# lists no component with other terms in this build. Moving it is a decision:
# edit the version and hash here, and the counts in the README.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/prolog;

  swiplVersion = "8.3.1";
  prologVersion = "10.1.21";

  runOutput = {
    id = "run";
    title = "Output";
    triggers = [ "run" ];
    takes = [
      "stdin"
      "argv"
    ];
    kinds = [
      "text/x-ansi"
      "text/plain"
      "application/vnd.playground.code+json"
      "application/vnd.playground.table+json"
    ];
    timeoutMs = 30000;
  };

  # The proof of the query at the cursor (runner.pl's `proof`).
  proofOutput = {
    id = "proof";
    title = "Proof";
    triggers = [ "demand" ];
    needs = "position";
    kinds = [
      "application/vnd.playground.tree+json"
      "text/plain"
    ];
    timeoutMs = 20000;
  };

  mkPackage =
    pkgs:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system})
        prolog-workers
        prolog-swipl
        prolog-grammar
        prolog-licenses
        ;
      source = {
        name = "Prolog";
        description = "Prolog, run by SWI-Prolog 10 on WebAssembly in your browser: write queries as ?- Goal. and see every answer. Checked as you type.";
        aliases = [ "swipl" ];
        extensions = [
          ".pl"
          ".pro"
        ];
        version = "${swiplVersion}-${prologVersion}";
        grammar = {
          scopeName = "source.prolog";
          path = "prolog.tmLanguage.json";
        };
        editor = {
          comments = {
            line = "%";
            block = [
              "/*"
              "*/"
            ];
          };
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
          ];
          indentUnit = "    ";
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
                  "swipl-web.js"
                  "swipl-web.wasm"
                  "swipl-web.data"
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
                  "config.json"
                  "swipl-web.js"
                  "swipl-web.wasm"
                  "swipl-web.data"
                ];
                policy = "wasm";
              }
            ];
          }
        ];
        outputs = [
          runOutput
          proofOutput
        ];
        examples = [
          {
            name = "Family relations";
            path = "examples/family.pl";
            expected = "examples/family.expected";
          }
          {
            name = "append/3 in every direction";
            path = "examples/append.pl";
            expected = "examples/append.expected";
          }
          {
            name = "Constraints: SEND + MORE";
            path = "examples/puzzle.pl";
            expected = "examples/puzzle.expected";
          }
          {
            name = "A syntax error";
            path = "examples/syntax-error.pl";
            expected = "examples/syntax-error.expected";
            status = "error";
          }
          {
            name = "Input and arguments";
            path = "examples/input.pl";
            expected = "examples/input.expected";
          }
        ];
        # The package's own code (MIT OR Apache-2.0), SWI-Prolog and its libraries (BSD-2-Clause),
        # the grammar (MIT).
        license = "(MIT OR Apache-2.0) AND BSD-2-Clause AND MIT";
      };
      src = pkgs.runCommand "playground-prolog-files" { } ''
        mkdir -p $out/examples
        cp ${prolog-workers}/{lsp,run}.js $out/
        cp ${prolog-swipl}/* $out/
        cp ${prolog-grammar}/prolog.tmLanguage.json ${prolog-grammar}/LICENSE.grammar $out/
        cp ${prolog-licenses}/* $out/
        cp ${
          pkgs.writeText "config.json" (
            builtins.toJSON {
              outputs = [
                runOutput
                proofOutput
              ];
            }
          )
        } $out/config.json
        cp ${root}/examples/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      id = "prolog";
      inherit src source;
    };
in
{
  flake.engines.prolog = cp.mkEngine "prolog" (pkgs: { }: mkPackage pkgs);

  perSystem =
    {
      config,
      pkgs,
      ...
    }:
    let
      swiplWasm = pkgs.runCommand "swipl-wasm-${swiplVersion}" { } ''
        mkdir $out
        tar xzf ${
          pkgs.fetchurl {
            url = "https://registry.npmjs.org/swipl-wasm/-/swipl-wasm-${swiplVersion}.tgz";
            hash = "sha512-0uLjpEDPgA3QLSFdjxrOFKJH4nIFLabTi29lJBFBNx61gTOlY+K287lXxCBX27I7RDsSm3V7Z7HU/5jN4AsDiw==";
          }
        } --strip-components=1 -C $out
      '';
      prolog = mkPackage pkgs;
    in
    {
      packages = {
        # The files the workers load: the system image and its libraries
        # (`.data`), the runtime (`.wasm`) and its Emscripten loader.
        prolog-swipl = pkgs.runCommand "prolog-swipl-${swiplVersion}" { } ''
          mkdir $out
          cp ${swiplWasm}/dist/swipl/swipl-web.{js,wasm,data} $out/
        '';

        # The licences that travel with the vendored files.
        prolog-licenses = pkgs.runCommand "prolog-licenses" { } ''
          mkdir $out
          cp ${swiplWasm}/LICENSE.txt $out/swipl.LICENSE
          cp ${
            pkgs.fetchurl {
              url = "https://raw.githubusercontent.com/arthwang/vsc-prolog/5e15f731d5ef8e0f3974589b84ddefe6a2bf78c7/LICENSE.txt";
              hash = "sha256-tkd7pde7U4AuVYigphU+aR5J39JbRUf+K5eJjEnRWaA=";
            }
          } $out/vsc-prolog.LICENSE
        '';

        prolog-grammar = config.npmTask {
          name = "prolog-grammar";
          sources = config.fileSets.npm;
          files = [ (root + "/grammar.ts") ];
          script = "node languages/prolog/grammar.ts $TMPDIR/grammar";
          installPhase = "cp -r $TMPDIR/grammar $out";
        };

        prolog-workers = config.npmTask {
          name = "prolog-workers";
          files = [
            (lib.fileset.fileFilter (
              f: (f.hasExt "ts" || f.hasExt "pl") && !lib.hasSuffix ".test.ts" f.name
            ) root)
          ];
          script = "node languages/prolog/build.ts $TMPDIR/workers";
          installPhase = "cp -r $TMPDIR/workers $out";
        };

        inherit prolog;
      };

      checks = {
        prolog-conformance = cp.checkLanguage pkgs prolog {
          diagnostic.text = "parent(tom, bob\n";
          hover = {
            text = "parent(tom, bob).\n?- parent(tom, X), atom_length(tom, N).\n";
            line = 1;
            character = 24;
            contains = "atom_length/2";
          };
          completion = {
            text = "parent(tom, bob).\nchild(X, Y) :- par\n";
            line = 1;
            character = 18;
            label = "parent";
          };
        };
        prolog-examples = cp.checkLanguage pkgs prolog { };

        prolog-input = config.npmTask {
          name = "prolog-input";
          full = true;
          files = [ (root + "/input.check.ts") ];
          script = "node languages/prolog/input.check.ts ${prolog}";
        };
      };
    };
}
