# The BQN language package (languages/bqn, docs/plan.md L41): CBQN, the interpreter in C, by its
# own Emscripten target:
#
#   packages.bqn            the package directory: manifest.json, the two workers, CBQN, the
#                           editor's reference, the grammar and the examples, with their licences
#   packages.bqn-wasm       cbqn.js and cbqn.wasm (_bqn/cbqn.nix)
#   packages.bqn-workers    lsp.js and run.js, the two workers bundled, reference.json (the help
#                           pages, the key map and the system values) and symbols.json (the glyphs by
#                           their keys, for the editor), from the sources of BQN and CBQN
#                           (languages/bqn/reference.ts)
#   checks.bqn-conformance  the conformance kit: an error, hover, completion of a system value, the
#                           table of glyphs, every example
#   checks.bqn-input        a stdin line and an argument reach the program, `•Exit' ends it, the
#                           editor runs nothing, and CBQN has every system value the editor offers
#                           (languages/bqn/input.check.ts)
#
# Two workers (the framework's docs/protocol.md §3), both on the same module:
#   lsp   compiles the document and never runs it; hover, completion, and Format, which puts the
#         glyph for each `\' and key.
#   run   `run' (a fresh CBQN per run, printed text streamed, then the last line's value) and
#         `explain' (CBQN's drawing of how each statement is parsed; nothing runs).
#
# What is pinned and why: CBQN 0.12.0, its newest release, and the sources of BQN's own project
# (mlochbaum/BQN) are nixpkgs' `cbqn' and `mbqn', so the flake lock pins both.
#
# Licences: CBQN under the MPL-2.0 of the three it offers, its sort MIT, its number printing
# Apache-2.0 or BSL-1.0; BQN's compiler, runtime and help ISC. The grammar is the package's own.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/bqn;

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
        "text/plain"
        "application/vnd.playground.diagnostics+json"
      ];
      timeoutMs = 20000;
    }
    {
      id = "explain";
      title = "Explain";
      triggers = [ "change" ];
      kinds = [
        "text/plain"
        "text/x-ansi"
      ];
      timeoutMs = 10000;
    }
  ];

  mkPackage =
    pkgs:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system}) bqn-wasm bqn-workers;
      source = {
        name = "BQN";
        description = "BQN in your browser: array programs in glyphs, run by CBQN ${bqn-wasm.version} on WebAssembly, each statement drawn as it is parsed, with the language's own help a hover away.";
        aliases = [ ];
        extensions = [ ".bqn" ];
        version = "CBQN ${bqn-wasm.version}";
        grammar = {
          scopeName = "source.bqn";
          path = "bqn.tmLanguage.json";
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
              "⟨"
              "⟩"
            ]
          ];
          quotes = [
            "\""
            "'"
          ];
          indentUnit = "  ";
          abbreviations.path = "symbols.json";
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
                  "cbqn.js"
                  "cbqn.wasm"
                  "reference.json"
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
                  "cbqn.js"
                  "cbqn.wasm"
                ];
                policy = "wasm";
              }
            ];
          }
        ];
        inherit outputs;
        examples = [
          {
            name = "The pattern on a snail's shell";
            path = "examples/shell.bqn";
            expected = "examples/shell.expected";
          }
          {
            name = "Rain between walls";
            path = "examples/rain.bqn";
            expected = "examples/rain.expected";
          }
          {
            name = "The Game of Life";
            path = "examples/life.bqn";
            expected = "examples/life.expected";
          }
          {
            name = "Input and arguments";
            path = "examples/input.bqn";
            expected = "examples/input.expected";
            stdin = "examples/input.stdin";
          }
          {
            name = "An error with its calls";
            path = "examples/error.bqn";
            expected = "examples/error.expected";
            status = "error";
          }
        ];
        license = "(MIT OR Apache-2.0) AND MPL-2.0 AND MIT AND (Apache-2.0 OR BSL-1.0) AND ISC AND SunPro";
      };
      src = pkgs.runCommand "playground-bqn-files" { } ''
        mkdir -p $out/examples
        cp ${bqn-workers}/* $out/
        cp ${bqn-wasm}/cbqn.{js,wasm} $out/
        cp ${root}/bqn.tmLanguage.json $out/
        cp ${root}/examples/* $out/examples/
        cp ${
          (import ./_source.nix { inherit pkgs; }).file {
            module = "modules/languages/_bqn/cbqn.nix";
            parts = [
              {
                name = "CBQN ${bqn-wasm.version}";
                licence = "MPL-2.0";
                url = "https://github.com/dzaima/CBQN/tree/v${bqn-wasm.version}";
              }
            ];
            changes = [ ./_bqn/entries.patch ];
          }
        } $out/cbqn.SOURCE.txt
        {
          cat ${pkgs.writeText "notice" ''
            cbqn.js and cbqn.wasm are CBQN ${bqn-wasm.version} (https://github.com/dzaima/CBQN, tag
            v${bqn-wasm.version}), used here under the Mozilla Public License 2.0, with the patch
            at the end of cbqn.SOURCE.txt.
            Parts of it have their own licences: the sort MIT, the number printing (Ryu) the
            Boost Software License 1.0. The compiler and runtime inside it, and the texts of
            reference.json and symbols.json, are BQN's (https://github.com/mlochbaum/BQN), under the ISC licence, as
            is Singeli (https://github.com/mlochbaum/Singeli), whose library is in some of the C.
            Emscripten built it and links in its own runtime and musl, the C library, both MIT.
          ''}
          for text in \
            ${bqn-wasm}/licenses/LICENSE-{MPL2,MIT-sort,Boost} ${pkgs.mbqn.src}/LICENSE \
            ${bqn-wasm}/licenses/LICENSE-{Singeli,Emscripten} ${
              (import ./_musl.nix { inherit pkgs; }).emscripten
            }; do
            printf '\n%s\n\n' "--------------------------------"
            cat $text
          done
        } > $out/cbqn.LICENSES.txt
      '';
    in
    cp.mkLanguage pkgs {
      id = "bqn";
      inherit src source;
    };
in
{
  flake.engines.bqn = cp.mkEngine "bqn" (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      bqn = mkPackage pkgs;
    in
    {
      toolchains.bqn.source = "https://github.com/dzaima/CBQN";

      packages = {
        inherit bqn;
        bqn-wasm = pkgs.callPackage ./_bqn/cbqn.nix { };
        bqn-workers = config.npmTask {
          name = "bqn-workers";
          files = [
            (lib.fileset.fileFilter (
              f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name && !lib.hasSuffix ".check.ts" f.name
            ) root)
            ../../languages/ended.ts
          ];
          script = ''
            mkdir $TMPDIR/workers
            node languages/bqn/build.ts ${config.packages.bqn-wasm.version} $TMPDIR/workers
            node languages/bqn/reference.ts ${pkgs.mbqn.src} ${config.packages.bqn-wasm.src} \
              $TMPDIR/workers
          '';
          installPhase = "cp -r $TMPDIR/workers $out";
        };
      };

      checks = {
        bqn-conformance = cp.checkLanguage pkgs bqn {
          invalid.text = "a ← (1+2\n";
          diagnostic.text = "total ← +´↕5\ntotl + 1\n";
          hover = {
            text = "⌽ 1‿2‿3\n";
            line = 0;
            character = 0;
            contains = "Reverse";
          };
          completion = {
            text = "•Sh";
            line = 0;
            character = 3;
            label = "Show";
          };
        };

        bqn-input = config.npmTask {
          name = "bqn-input";
          full = true;
          files = [
            (root + "/input.check.ts")
            (root + "/../late-lines.check.ts")
            (root + "/explain.expected")
          ];
          script = "node languages/bqn/input.check.ts ${bqn}";
        };
      };
    };
}
