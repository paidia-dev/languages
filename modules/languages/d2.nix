# The D2 package (languages/d2, docs/plan.md L111): diagrams in the language D2, drawn by D2's own
# WebAssembly.
#
#   packages.d2             the package directory: manifest.json, the worker, D2 (d2.wasm), the grammar, the
#                           examples and the licences
#   packages.d2-worker      server.js, the worker
#   packages.d2-grammar     Shiki's grammar with its licence
#   packages.d2-notices     the licences of the Go modules in d2.wasm
#   checks.d2-conformance   the conformance kit: errors, completion, formatting, every example
#   checks.d2-behaviour     the page's colours and a diagram's own, the boards, the places of its shapes, a
#                           file beside the code, the layouts (languages/d2/behaviour.check.ts)
#
# `@d2lang/d2' on npm holds D2 as TinyGo compiles it, 14 MB, and TinyGo's glue. Its JavaScript, which
# starts a worker of its own, is not used: d2.ts calls the functions of d2.wasm, as `dist/browser/worker.js'
# there does. To move it, change its version and hash; `core' is the release of the source, whose go.mod
# names the modules. `d2-behaviour' fails if d2.wasm says that it is another release.
#
# Licences: D2 is MPL-2.0, with its layouts dagre (MIT), ELK (EPL-2.0) and TALA (MPL-2.0). Its npm package
# has the notices of what D2 ported or bundles: Rough.js, MathJax (Apache-2.0), the fonts (OFL-1.1), TinyGo.
# It leaves out the Go modules, which `d2-notices' adds, and Adobe's notice on the fonts. The grammar is
# MIT.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/d2;

  core = {
    version = "0.12.1";
    hash = "sha256-U8d+wzybt0vFP8N8EEYM6pS4WbNQmlmWFsbuG7QfuRo=";
    vendorHash = "sha256-QeqPh6vTAu2o7cHUTn90Rd9/v6mGJmeg6k+LQvd1sFQ=";
  };
  version = "D2 ${core.version}";

  tarballs =
    pkgs:
    import ./_npm-tarballs.nix { inherit lib pkgs; } "d2" {
      "@d2lang/d2" = {
        version = "0.5.1";
        hash = "sha512-H+mwQ3J1nyFcWughe5KcqY4Hg8bP/p5koetyA/O6Xpwp0Vau0+8QHLt1KarZ5pgFvUlc6AFumqXeC7k1+UQNCQ==";
      };
    };
  sourceOf =
    pkgs:
    pkgs.fetchFromGitHub {
      owner = "d2lang";
      repo = "d2";
      rev = "v${core.version}";
      inherit (core) hash;
    };

  outputs = [
    {
      id = "drawing";
      title = "Drawing";
      triggers = [
        "run"
        "change"
        "demand"
      ];
      kinds = [
        "image/svg+xml"
        "application/vnd.playground.trace+json"
        "text/plain"
        "application/vnd.playground.diagnostics+json"
      ];
      options = [
        {
          id = "layout";
          title = "Layout";
          values = [
            {
              id = "dagre";
              title = "dagre";
            }
            {
              id = "elk";
              title = "ELK";
            }
            {
              id = "tala";
              title = "TALA";
            }
          ];
        }
      ];
      timeoutMs = 10000;
    }
  ];

  examples = [
    {
      name = "How a fridge makes cold";
      file = "fridge";
    }
    {
      name = "A secret agreed in the open";
      file = "secret";
    }
    {
      name = "The tables of a museum";
      file = "museum";
      files = [
        {
          path = "works.d2";
          source = "examples/works.d2";
        }
      ];
    }
    {
      name = "Wolf, goat and cabbage, step by step";
      file = "river";
    }
    {
      name = "Why the sky is blue: text, formula, code";
      file = "sky";
    }
    {
      name = "Mistakes";
      file = "mistakes";
      status = "error";
    }
  ];

  mkPackage =
    pkgs:
    let
      inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) d2-worker d2-grammar d2-notices;
      npm = "${(tarballs pkgs).directory}/@d2lang/d2";
      source = {
        name = "D2";
        description = "Diagrams in the language D2, drawn by D2 itself as WebAssembly in your browser, as you type: shapes inside of shapes, sequence diagrams, tables, classes, formulas, and boards that build on one another. Choose the layout: dagre, ELK or TALA. Errors are underlined, the text can be formatted, and each shape in the drawing leads to its places in the text. Icons from the web are not loaded, and links in a diagram cannot be followed.";
        inherit version outputs;
        extensions = [ ".d2" ];
        grammar = {
          scopeName = "source.d2";
          path = "d2.tmLanguage.json";
        };
        editor = {
          comments = {
            line = "#";
            block = [
              "\"\"\""
              "\"\"\""
            ];
          };
          indentUnit = "  ";
        };
        readsFiles = true;
        workers = [
          {
            id = "server";
            serves = [
              "lsp"
              "outputs"
            ];
            variants = [
              {
                runtime = "wasm";
                entry = "server.js";
                files = [
                  "server.js"
                  "d2.wasm"
                ];
                policy = "wasm";
              }
            ];
          }
        ];
        examples = map (
          { file, ... }@example:
          removeAttrs example [ "file" ]
          // {
            path = "examples/${file}.d2";
            expected.drawing = "examples/${file}.drawing";
          }
        ) examples;
        license = "(MIT OR Apache-2.0) AND MPL-2.0 AND EPL-2.0 AND Apache-2.0 AND MIT AND BSD-3-Clause AND ISC AND OFL-1.1 AND Apache-2.0 WITH LLVM-exception AND SunPro";
      };
      sourceFile = (import ./_source.nix { inherit pkgs; }).file {
        module = "modules/languages/d2.nix";
        parts = [
          {
            name = version;
            licence = "MPL-2.0";
            url = "https://github.com/d2lang/d2/archive/refs/tags/v${core.version}.tar.gz";
          }
          {
            name = "elk-go, the layout ELK";
            licence = "EPL-2.0";
            url = "https://github.com/d2lang/elk-go";
          }
        ];
      };
      src = pkgs.runCommand "playground-d2-files" { } ''
        mkdir $out
        cp ${d2-worker}/server.js ${d2-grammar}/d2.tmLanguage.json $out/
        cp ${npm}/dist/wasm/d2.wasm $out/
        cp -r ${root}/examples $out/
        cp ${npm}/LICENSE.txt $out/d2.LICENSE.txt
        {
          # A line that npm/licences.ts would take for a part and its licence is indented.
          sed 's/^GWT [0-9.]* Runtime/  &/' ${npm}/THIRD_PARTY_NOTICES.txt
          printf '\nLLVM, in TinyGo, has beside the Apache License, whose text stands above:\n\n'
          cat ${pkgs.spdx-license-list-data.text}/text/LLVM-exception.txt
          printf '\nThe fonts Source Sans Pro, Source Code Pro and Fuzzy Bubbles\n\n'
          cat ${sourceOf pkgs}/d2renderers/d2fonts/SourceSansPro-OFL.txt
          cat ${d2-notices}
        } > $out/d2.NOTICES.txt
        cp ${(import ./_grammar-notice.nix { inherit pkgs; } [ "d2" ])} $out/d2.tmLanguage.LICENSE
        cp ${sourceFile} $out/d2.SOURCE.txt
      '';
    in
    cp.mkLanguage pkgs {
      id = "d2";
      inherit src source;
    };
in
{
  flake.engines.d2 = cp.mkEngine "d2" (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      package = mkPackage pkgs;
    in
    {
      inherit (tarballs pkgs) toolchains;

      packages = {
        d2 = package;

        d2-worker = config.npmTask {
          name = "d2-worker";
          files = [
            (lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".check.ts" f.name) root)
            ../../languages/beside.ts
            ../../languages/areas.ts
            ../../languages/described.ts
            ../../languages/show.ts
          ];
          # A copy, so that the comments in the bundle name a path of the build, not of the store.
          script = ''
            cp -r --no-preserve=mode ${(tarballs pkgs).directory} libraries
            node languages/d2/build.ts $PWD/libraries/@d2lang/d2 $TMPDIR/worker
          '';
          installPhase = "cp -r $TMPDIR/worker $out";
        };

        d2-grammar = config.npmTask {
          name = "d2-grammar";
          files = [ (root + "/grammar.ts") ];
          script = "node languages/d2/grammar.ts $TMPDIR/grammar";
          installPhase = "cp -r $TMPDIR/grammar $out";
        };

        d2-notices =
          let
            modules =
              (pkgs.buildGoModule {
                pname = "d2";
                inherit (core) version vendorHash;
                src = sourceOf pkgs;
              }).goModules;
          in
          pkgs.runCommand "d2-notices" { nativeBuildInputs = [ pkgs.go ]; } ''
            export HOME=$TMPDIR GOFLAGS=-mod=vendor GOTOOLCHAIN=local
            cp -r --no-preserve=mode ${sourceOf pkgs} source
            cd source
            cp -r --no-preserve=mode ${modules} vendor
            GOOS=js GOARCH=wasm go list -deps -tags tinygo,goroutines.inert \
              -f '{{with .Module}}{{.Path}} {{.Version}}{{end}}' ./d2js | sort -u > linked
            grep -q '^github.com/yuin/goldmark' linked
            while read -r module release; do
              # D2 itself has no version there.
              [ -n "$release" ] || continue
              found=
              for text in vendor/$module/{LICENSE,LICENCE,COPYING,NOTICE}*; do
                [ -f "$text" ] || continue
                found=1
                printf '\n-- %s %s --\n\n' "$module" "$release"
                cat "$text"
              done
              [ -n "$found" ] || { echo "no licence of $module" >&2; exit 1; }
            done < linked > $out
          '';
      };

      checks = {
        d2-conformance = cp.checkLanguage pkgs package {
          invalid.text = "a: {";
          diagnostic.text = "a: {shape: foo}";
          completion = {
            text = "a: {shape: }";
            line = 0;
            character = 11;
            label = "cylinder";
          };
        };
        d2-behaviour = config.npmTask {
          name = "d2-behaviour";
          full = true;
          files = [ (root + "/behaviour.check.ts") ];
          script = "node languages/d2/behaviour.check.ts ${package}";
        };
      };
    };
}
