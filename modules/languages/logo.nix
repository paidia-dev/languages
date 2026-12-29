# The Logo language package (languages/logo, docs/plan.md L41): jslogo, Joshua Bell's Logo in
# JavaScript, made for the browser:
#
#   packages.logo            the package directory: manifest.json, the two workers, jslogo, the
#                            editor's reference, the grammar and the examples, with their licences
#   packages.logo-jslogo     jslogo.js: its interpreter and its turtle, with one small patch
#   packages.logo-workers    lsp.js and run.js, the two workers bundled, and reference.json, from
#                            jslogo's language guide (languages/logo/reference.ts)
#   checks.logo-conformance  the conformance kit: errors, hover, completion, definition, every
#                            example
#   checks.logo-behaviour    the reader's input, drawings, an error with its calls, a program
#                            without an end, an editor that runs nothing, and jslogo's own tests
#                            (languages/logo/behaviour.check.ts)
#
# Two workers (the framework's docs/protocol.md §3) on the same script:
#   lsp   reads the document as jslogo reads it and never runs it: errors, hover, completion,
#         definitions.
#   run   `run', a fresh interpreter per run: printed text streamed, then the drawing as SVG.
#
# What is pinned and why: jslogo by commit, since it has no releases.
#
# The patch (_logo/arity.patch) replaces the one `eval' of the interpreter, which only sets how
# many inputs a procedure takes; so nothing evaluates JavaScript and the policy is `plain'.
#
# Licences: jslogo Apache-2.0. Its flood fill comes from another project without a licence text,
# so it is left out, and drawing.ts has its own. The grammar is the package's own.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/logo;

  outputs = [
    {
      id = "run";
      title = "Output";
      triggers = [ "run" ];
      takes = [ "stdin" ];
      kinds = [
        "text/x-ansi"
        "image/svg+xml"
        "application/vnd.playground.diagnostics+json"
      ];
      # Beyond the worker's own limit, which shows the drawing so far.
      timeoutMs = 30000;
    }
  ];

  # How long a program may run before run.ts stops it.
  limitMs = 25000;

  mkPackage =
    pkgs:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system}) logo-jslogo logo-workers;
      source = {
        name = "Logo";
        description = "Logo in your browser: a turtle that draws, words and lists, run by jslogo, which follows UCBLogo. The drawing is sharp at any size. Procedures and lists run at most 20,000 deep inside each other, and there are no files.";
        aliases = [ "ucblogo" ];
        extensions = [
          ".logo"
          ".lgo"
        ];
        version = "jslogo ${logo-jslogo.version}";
        grammar = {
          scopeName = "source.logo";
          path = "logo.tmLanguage.json";
        };
        editor = {
          comments.line = ";";
          # A word begins with `"' and nothing closes it.
          quotes = [ ];
          indentUnit = "  ";
          # `member?', `do.while', `:size'
          wordChars = "?.:";
        };
        workers = [
          {
            id = "lsp";
            serves = [ "lsp" ];
            variants = [
              {
                runtime = "js";
                entry = "lsp.js";
                files = [
                  "lsp.js"
                  "jslogo.js"
                  "reference.json"
                ];
                policy = "plain";
              }
            ];
          }
          {
            id = "run";
            serves = [ "outputs" ];
            variants = [
              {
                runtime = "js";
                entry = "run.js";
                files = [
                  "run.js"
                  "jslogo.js"
                  "config.json"
                ];
                policy = "plain";
              }
            ];
          }
        ];
        inherit outputs;
        examples = [
          {
            name = "Tiles that join up";
            path = "examples/tiles.logo";
          }
          {
            name = "A sunflower";
            path = "examples/sunflower.logo";
          }
          {
            name = "A tree";
            path = "examples/tree.logo";
          }
          {
            name = "A snowflake from a word";
            path = "examples/snowflake.logo";
            expected = "examples/snowflake.expected";
          }
          {
            name = "A treasure map, from input";
            path = "examples/input.logo";
            expected = "examples/input.expected";
            stdin = "examples/input.stdin";
          }
          {
            name = "An error with its calls";
            path = "examples/error.logo";
            expected = "examples/error.expected";
            status = "error";
          }
        ];
        license = "(MIT OR Apache-2.0) AND Apache-2.0";
      };
      src = pkgs.runCommand "playground-logo-files" { } ''
        mkdir -p $out/examples
        cp ${logo-workers}/* $out/
        cp ${logo-jslogo}/{jslogo.js,jslogo.LICENSE.md} $out/
        cp ${root}/logo.tmLanguage.json $out/
        cp ${pkgs.writeText "config.json" (builtins.toJSON { inherit limitMs; })} $out/config.json
        cp ${root}/examples/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      id = "logo";
      inherit src source;
    };
in
{
  flake.engines.logo = cp.mkEngine "logo" (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      logo = mkPackage pkgs;
    in
    {
      toolchains.jslogo = {
        source = "https://github.com/inexorabletash/jslogo";
        languages = [ "logo" ];
        version = config.packages.logo-jslogo.src.rev;
        branch = "main";
      };

      packages = {
        inherit logo;

        logo-jslogo = pkgs.stdenvNoCC.mkDerivation {
          pname = "jslogo";
          version = "2026-10-02";
          src = pkgs.fetchFromGitHub {
            owner = "inexorabletash";
            repo = "jslogo";
            rev = "26dfcac41daa4477182ce7c1a00acbd913ab5fd5";
            hash = "sha256-1H1dNZe1sBtpYsBsTzMQFQnV57KTB08u++zMND9aiQM=";
          };
          patches = [ ./_logo/arity.patch ];
          installPhase = ''
            mkdir $out
            {
              cat ${pkgs.writeText "notice" ''
                // jslogo (https://github.com/inexorabletash/jslogo): its logo.js and turtle.js, with
                // the patch modules/languages/_logo/arity.patch of
                // https://github.com/paidia-dev/languages. Licence: jslogo.LICENSE.md.
              ''}
              cat logo.js turtle.js
            } > $out/jslogo.js
            if grep -n 'eval(' $out/jslogo.js; then
              echo "jslogo evaluates JavaScript" >&2
              exit 1
            fi
            # The file names the licence; its words come from SPDX.
            { cat LICENSE.md; printf '\n'; cat ${pkgs.spdx-license-list-data.text}/text/Apache-2.0.txt; } \
              > $out/jslogo.LICENSE.md
            cp language.html tests.js $out/
          '';
        };

        logo-workers = config.npmTask {
          name = "logo-workers";
          files = [
            (lib.fileset.fileFilter (
              f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name && !lib.hasSuffix ".check.ts" f.name
            ) root)
            ../../languages/ended.ts
          ];
          script = ''
            mkdir $TMPDIR/workers
            node languages/logo/build.ts ${config.packages.logo-jslogo.version} $TMPDIR/workers
            node languages/logo/reference.ts ${config.packages.logo-jslogo} \
              $TMPDIR/workers/reference.json
          '';
          installPhase = "cp -r $TMPDIR/workers $out";
        };
      };

      checks = {
        logo-conformance = cp.checkLanguage pkgs logo {
          invalid.text = "repeat 4 [forward 100 right 90\n";
          diagnostic.text = "to square :side\n  repeat 4 [forward :side rihgt 90]\nend\n";
          hover = {
            text = "forward 100\n";
            line = 0;
            character = 2;
            contains = "Move turtle forward";
          };
          completion = {
            text = "forw";
            line = 0;
            character = 4;
            label = "forward";
          };
          definition = {
            text = "to square :side\n  repeat 4 [forward :side right 90]\nend\nsquare 50\n";
            line = 3;
            character = 2;
            target = {
              line = 0;
              character = 3;
            };
          };
        };

        logo-behaviour = config.npmTask {
          name = "logo-behaviour";
          full = true;
          files = map (name: root + "/${name}.ts") [
            "behaviour.check"
            "drawing"
            "interpreter"
            "tokens"
            "../late-lines.check"
          ];
          script = "node languages/logo/behaviour.check.ts ${logo} ${config.packages.logo-jslogo}";
        };
      };
    };
}
