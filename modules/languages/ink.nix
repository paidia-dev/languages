# The ink language package (languages/ink, docs/plan.md L106): a branching story, played in the result, and
# a map of its knots. inkjs compiles the story, says what is wrong with it, and plays it:
#
#   packages.ink            the package directory: manifest.json, the worker, the grammar and the examples,
#                           with the licences
#   packages.ink-worker     worker.js, with inkjs in it
#   packages.ink-grammar    the ink language's own TextMate grammar, as JSON
#   checks.ink-conformance  the conformance kit: errors, hover, completion, a story in two files, every
#                           example
#   checks.ink-behaviour    the buttons of a story, one that has no end, the places of errors, the map
#                           (languages/ink/behaviour.check.ts)
#
# One worker answers the editor and the outputs: a play is short, and one without an end is stopped
# (story.ts).
#
# inkjs comes from npm's registry (_npm-tarballs.nix).
#
# Licences: inkjs and the grammar MIT.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/ink;
  version = "2.4.1";
  grammarRev = "246fba563dec373a1076894a4ee78b8e99ac160d";

  diagnostics = "application/vnd.playground.diagnostics+json";
  table = "application/vnd.playground.table+json";

  example =
    {
      name,
      file,
      maps ? true,
      ...
    }@given:
    {
      inherit name;
      path = "examples/${file}.ink";
      expected = {
        story = "examples/${file}.ink.story";
      }
      // lib.optionalAttrs maps { map = "examples/${file}.ink.map"; };
    }
    // removeAttrs given [
      "name"
      "file"
      "maps"
    ];

  mkPackage =
    pkgs:
    let
      inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) ink-worker ink-grammar;
    in
    cp.mkLanguage pkgs {
      id = "ink";
      src = pkgs.runCommand "playground-ink-files" { } ''
        mkdir -p $out/examples
        cp ${ink-worker}/* ${ink-grammar}/* $out/
        cp ${root}/examples/* $out/examples/
      '';
      source = {
        name = "Ink";
        description = "Branching stories in ink, inkle's language for them, played in the result with a button for each choice, beside the values of their variables and a map of their knots. inkjs compiles and plays them. Tags are shown as text, and there are no functions from outside.";
        aliases = [ "inkle" ];
        extensions = [ ".ink" ];
        version = "inkjs ${version}";
        readsFiles = true;
        grammar = {
          scopeName = "source.ink";
          path = "ink.tmLanguage.json";
        };
        editor = {
          comments = {
            line = "//";
            block = [
              "/*"
              "*/"
            ];
          };
          # A story is prose.
          wrap = true;
        };
        workers = [
          {
            id = "ink";
            serves = [
              "lsp"
              "outputs"
            ];
            variants = [
              {
                runtime = "js";
                entry = "worker.js";
                files = [ "worker.js" ];
                policy = "plain";
              }
            ];
          }
        ];
        outputs = [
          {
            id = "story";
            title = "Story";
            triggers = [ "run" ];
            kinds = [
              "text/plain"
              table
              diagnostics
            ];
            parts = [
              {
                id = "text";
                title = "Story";
                kinds = [
                  "text/plain"
                  diagnostics
                ];
              }
              {
                id = "variables";
                title = "Variables";
                kinds = [ table ];
              }
            ];
          }
          {
            id = "map";
            title = "Map";
            triggers = [
              "run"
              "change"
            ];
            kinds = [
              "application/vnd.playground.graph+json"
              "text/plain"
              diagnostics
            ];
          }
        ];
        examples = map example [
          {
            name = "Two minutes to midnight";
            file = "station";
          }
          {
            name = "The lighthouse";
            file = "lighthouse";
          }
          {
            name = "A conversation";
            file = "tea";
          }
          {
            name = "Things in a pocket";
            file = "pockets";
          }
          {
            name = "A game of dice";
            file = "dice";
          }
          {
            name = "A story in two files";
            file = "visits";
            files = [
              {
                path = "numbers.ink";
                source = "examples/numbers.ink";
              }
            ];
          }
          {
            name = "An arrow to nowhere";
            file = "missing";
            status = "error";
          }
        ];
        license = "(MIT OR Apache-2.0) AND MIT";
      };
    };
in
{
  flake.engines.ink = cp.mkEngine "ink" (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      ink = mkPackage pkgs;
      library = import ./_npm-tarballs.nix { inherit lib pkgs; } "ink" {
        inkjs = {
          inherit version;
          hash = "sha512-UMM073hB7QoUtYBMuc2smf+zOIA8fPyNAZzedJfCVfm0v5qIX+EJBs1KgBBMEdO7CKExqESi9skDJVw3njqofA==";
        };
      };
    in
    {
      toolchains = library.toolchains // {
        ink-grammar = {
          source = "https://github.com/inkle/ink-tmlanguage";
          languages = [ "ink" ];
          version = grammarRev;
          branch = "master";
        };
      };

      packages = {
        inherit ink;
        ink-worker = config.npmTask {
          name = "ink-worker";
          files = [
            (lib.fileset.fileFilter (
              f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name && !lib.hasSuffix ".check.ts" f.name
            ) root)
            ../../languages/beside.ts
            ../../languages/show.ts
          ];
          script = ''
            cp -r ${library.directory} languages/ink/node_modules
            node languages/ink/build.ts ${version} $TMPDIR/worker
            cp languages/ink/node_modules/inkjs/LICENSE.md $TMPDIR/worker/inkjs.LICENSE.md
          '';
          installPhase = "cp -r $TMPDIR/worker $out";
        };
        ink-grammar =
          pkgs.runCommand "ink-grammar"
            {
              nativeBuildInputs = [ pkgs.python3 ];
              plist = pkgs.fetchurl {
                url = "https://raw.githubusercontent.com/inkle/ink-tmlanguage/${grammarRev}/grammars/Ink.tmLanguage";
                hash = "sha256-+qV5yyezwV1ASQrGJokC1B7pTn8V74ET+rtfwV8vvHM=";
              };
              licence = pkgs.fetchurl {
                url = "https://raw.githubusercontent.com/inkle/ink-tmlanguage/${grammarRev}/LICENSE";
                hash = "sha256-s2z569cILPgUBbWJig/+Fu4f/WRLoeuU3S7GofPU/nA=";
              };
            }
            ''
              mkdir $out
              python3 -c 'import json, plistlib, sys; json.dump(plistlib.load(sys.stdin.buffer), sys.stdout)' \
                < $plist > $out/ink.tmLanguage.json
              cp $licence $out/ink.tmLanguage.LICENSE
            '';
      };

      checks = {
        ink-conformance = cp.checkLanguage pkgs ink {
          invalid.text = "Hello\n-> nowhere\n";
          diagnostic.text = "Hello\n-> nowhere\n";
          hover = {
            text = "-> cave\n=== cave ===\nIt is dark.\n-> END\n";
            line = 0;
            character = 4;
            contains = "It is dark.";
          };
          completion = {
            text = "Hello\n->\n=== cave ===\nIt is dark.\n-> END\n";
            line = 1;
            character = 2;
            label = "cave";
          };
          documentContext = {
            text = "INCLUDE more.ink\n-> cave\n";
            files = [
              {
                name = "more.ink";
                text = "=== cave ===\nIt is dark.\n-> END\n";
              }
            ];
          };
        };
        ink-behaviour = config.npmTask {
          name = "ink-behaviour";
          full = true;
          files = [ (root + "/behaviour.check.ts") ];
          script = "node languages/ink/behaviour.check.ts ${ink}";
        };
      };
    };
}
