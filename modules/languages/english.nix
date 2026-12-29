# The English language package (languages/english, docs/plan.md L107): a text in English, and what Harper
# (Automattic), a checker of grammar, spelling and style, finds in it:
#
#   packages.english            the package directory: manifest.json, the worker, Harper's module, the
#                               grammar and the examples, with their licences
#   packages.harper-wasm, -glue, -notices
#                               Harper on WebAssembly, compiled from its source without the trained models
#                               that it brings (_english/harper.nix)
#   packages.english-worker     worker.js, with wasm-bindgen's glue
#   checks.english-conformance  the conformance kit: a mistake, hover, a fix, every example
#   checks.english-behaviour    dialects, places after an emoji, the fixes, the corrected text
#                               (languages/english/behaviour.check.ts)
#   checks.english-tests        a page's exercise (languages/english/tests.check.ts, L67)
#
# One worker answers the editor and the outputs, as Harper with its dictionary takes some 160 MB.
#
# Licences: Harper is Apache-2.0, its crates MIT, Apache-2.0, BSD, MPL-2.0 and alike
# (harper.THIRD-PARTY-NOTICES.txt names each). Its dictionary began as SCOWL, whose terms are in
# harper.SCOWL.txt. The grammar is the package's own.
{
  inputs,
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/english;
  version = "3.4.0";

  # A page's exercise (L67).
  tests = import ./_tests.nix;

  diagnostics = "application/vnd.playground.diagnostics+json";

  dialect = {
    id = "dialect";
    title = "Dialect";
    values =
      map
        (title: {
          id = lib.toLower title;
          inherit title;
        })
        [
          "American"
          "British"
          "Australian"
          "Canadian"
          "Indian"
        ];
  };

  live = {
    triggers = [
      "run"
      "change"
    ];
    # Harper builds its rules at the first text in each dialect, 0.5 to 1 s here and more on a phone. The default
    # after a change is 2 s, and a worker that is stopped then begins again.
    timeoutMs = 10000;
  };

  example =
    {
      name,
      file,
      checked ? false,
      ...
    }@given:
    {
      inherit name;
      path = "examples/${file}";
      expected = {
        corrections = "examples/${file}.corrections";
        corrected = "examples/${file}.corrected";
      }
      // lib.optionalAttrs checked { check = "examples/${file}.check"; };
    }
    // removeAttrs given [
      "name"
      "file"
      "checked"
    ];

  mkPackage =
    pkgs:
    let
      inherit (self.packages.${pkgs.stdenv.hostPlatform.system})
        english-worker
        harper-notices
        ;
    in
    cp.mkLanguage pkgs {
      id = "english";
      src = pkgs.runCommand "playground-english-files" { } ''
        mkdir -p $out/examples
        cp ${english-worker}/* ${harper-notices}/* ${root}/english.tmLanguage.json $out/
        cp ${
          (import ./_source.nix { inherit pkgs; }).file {
            module = "modules/languages/english.nix";
            crates = harper-notices;
          }
        } $out/english.SOURCE.txt
        cp ${pkgs.scowl.src}/scowl/Copyright $out/harper.SCOWL.txt
        cp ${root}/examples/* $out/examples/
      '';
      source = {
        name = "English prose";
        description = "A text in English, checked by Harper: spelling, grammar, punctuation and style, each with a suggestion. The outputs are a table of the corrections and the corrected text. Harper finds many mistakes, not all.";
        aliases = [
          "harper"
          "prose"
        ];
        extensions = [
          ".txt"
          ".md"
        ];
        version = "Harper ${version}";
        grammar = {
          scopeName = "text.english";
          path = "english.tmLanguage.json";
        };
        editor = {
          quotes = [ ];
          wordChars = "'’-";
          wrap = true;
        };
        # The dialect holds in the editor too.
        readsSettings = true;
        workers = [
          {
            id = "english";
            serves = [
              "lsp"
              "outputs"
            ];
            variants = [
              {
                runtime = "wasm";
                entry = "worker.js";
                files = [
                  "worker.js"
                  "harper_wasm_bg.wasm"
                ];
                policy = "wasm";
              }
            ];
          }
        ];
        outputs = [
          (
            live
            // {
              id = "corrections";
              options = [ dialect ];
              title = "Corrections";
              kinds = [
                "application/vnd.playground.table+json"
                "text/plain"
                diagnostics
              ];
            }
          )
          (
            live
            // {
              id = "corrected";
              title = "Corrected";
              kinds = [
                "application/vnd.playground.code+json"
                diagnostics
              ];
            }
          )
          (tests.output 20000)
        ];
        examples = map example [
          {
            name = "A letter about a cold flat";
            file = "letter.txt";
          }
          {
            name = "Words that sound alike";
            file = "alike.txt";
          }
          {
            name = "Verbs and comparisons";
            file = "verbs.txt";
          }
          {
            name = "Nothing to correct";
            file = "clean.txt";
          }
          {
            name = "Tests";
            file = "tests.txt";
            checked = true;
            tests = "examples/tests.tests.txt";
          }
        ];
        license = "(MIT OR Apache-2.0) AND Apache-2.0 AND MIT AND BSD-2-Clause AND BSD-3-Clause AND MPL-2.0 AND ISC AND CC0-1.0 AND Zlib AND Unicode-3.0 AND Apache-2.0 WITH LLVM-exception AND HPND";
      };
    };
in
{
  flake.engines.english = cp.mkEngine "english" (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      english = mkPackage pkgs;
      harper = import ./_english/harper.nix {
        inherit
          pkgs
          inputs
          cp
          version
          ;
      };
    in
    {
      toolchains.harper = {
        source = "https://github.com/Automattic/harper";
        languages = [ "english" ];
        inherit version;
      };

      packages = {
        inherit english;
        inherit (harper) harper-wasm harper-glue harper-notices;

        english-worker = config.npmTask {
          name = "english-worker";
          files = [
            (lib.fileset.fileFilter (
              f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name && !lib.hasSuffix ".check.ts" f.name
            ) root)
            ../../languages/show.ts
            tests.shared
          ];
          script = ''
            node languages/english/build.ts ${version} ${harper.harper-glue}/harper_wasm.js $TMPDIR/worker
            cp ${harper.harper-glue}/harper_wasm_bg.wasm $TMPDIR/worker/
            cp ${harper.licence} $TMPDIR/worker/harper.LICENSE.txt
          '';
          installPhase = "cp -r $TMPDIR/worker $out";
        };
      };

      checks = {
        english-conformance = cp.checkLanguage pkgs english {
          # No `invalid': every text has its corrections.
          diagnostic.text = "This is teh end.\n";
          hover = {
            text = "This is teh end.\n";
            line = 0;
            character = 9;
            contains = "misspellings of the word `the`";
          };
        };
        english-behaviour = config.npmTask {
          name = "english-behaviour";
          full = true;
          files = [ (root + "/behaviour.check.ts") ];
          script = "node languages/english/behaviour.check.ts ${english}";
        };
        english-tests = tests.check config {
          id = "english";
          package = english;
        };
      };
    };
}
