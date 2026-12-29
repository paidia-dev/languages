# The package for formulas written in LaTeX (languages/latex-math, docs/plan.md L103): Temml turns LaTeX into
# MathML, which a page draws itself, and Speech Rule Engine says the formula in words and in Braille:
#
#   packages.latex-math             the package directory: manifest.json, the worker, the engine with its
#                                   rules for each language, the grammar and the examples, with the licences
#   packages.latex-math-worker      worker.js, the worker bundled with Temml
#   checks.latex-math-conformance   the conformance kit: errors, hover, completion, every example
#   checks.latex-math-behaviour     the words of each error, each language and style, Braille, what a page
#                                   does not draw, and the verdicts (languages/latex-math/behaviour.check.ts)
#
# What is pinned and why: both libraries come from npm's registry (_npm-tarballs.nix). Speech Rule Engine is a
# candidate for 5.0, which the registry names as its latest version.
#
# Licences: Temml MIT, with mhchem's part Apache-2.0; Speech Rule Engine Apache-2.0, with xmldom and
# wicked-good-xpath (MIT) in its file.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/latex-math;

  libraries = {
    temml = {
      version = "0.14.1";
      hash = "sha512-g4mi74qfAvLPLxI6QRnIIxOVhy3q7cZPMrXFWyh0JOVM47yYWpz5zd7n+Sk+aPDEue/t9rvSnxSW7KKvYPJHRg==";
    };
    speech-rule-engine = {
      version = "5.0.0-rc.5";
      hash = "sha512-dNj5VhgO7KS3UDw4vxYI7PFtwacEG9P4UHDFvM3LlQsDZ0j//TDe+aKdXN0QCG06F65pQS/9zZeOjt7Eqro2Ag==";
    };
  };
  # What is in the engine's file, which has no text of their licences.
  bundled = {
    "@xmldom/xmldom" = {
      version = "0.9.12";
      hash = "sha512-5AXjrcMClTryPe9LgZrygpB1lj7s0S9E0+W+AHaVKAVyHanafK86iPSvG5xHVSp/jC+VH1UXu0TAEmY279xH7A==";
    };
    wicked-good-xpath = {
      version = "1.3.0";
      hash = "sha512-Gd9+TUn5nXdwj/hFsPVx5cuHHiF5Bwuc30jZ4+ronF1qHK5O7HD0sgmXWSEgwKquT3ClLoKPVbO6qGwVwLzvAw==";
    };
  };
  fetched = pkgs: import ./_npm-tarballs.nix { inherit lib pkgs; } "latex-math";
  directory = pkgs: (fetched pkgs (libraries // bundled)).directory;

  # The languages that the engine speaks, by their own names.
  languages = {
    af = "Afrikaans";
    ca = "Català";
    da = "Dansk";
    de = "Deutsch";
    en = "English";
    es = "Español";
    fr = "Français";
    hi = "हिन्दी";
    it = "Italiano";
    ko = "한국어";
    nb = "Norsk bokmål";
    nn = "Norsk nynorsk";
    sv = "Svenska";
  };
  # The rules for each are a file of their own, which a page fetches when a formula is first read so.
  rules = name: "mathmaps/${name}.json";
  first = [
    "base"
    "en"
    "nemeth"
  ];

  tests = import ./_tests.nix;
  diagnostics = "application/vnd.playground.diagnostics+json";
  triggers = [
    "run"
    "change"
  ];
  outputs = [
    {
      id = "formula";
      title = "Formula";
      inherit triggers;
      kinds = [
        "application/mathml+xml"
        "text/plain"
        diagnostics
      ];
    }
    {
      id = "spoken";
      title = "In words";
      inherit triggers;
      kinds = [ "text/plain" ];
      options = [
        {
          id = "language";
          title = "Language";
          values = [
            {
              id = "page";
              title = "The page's language";
            }
          ]
          ++ lib.mapAttrsToList (id: title: { inherit id title; }) languages;
        }
        {
          id = "style";
          title = "Style";
          values = [
            {
              id = "clearspeak";
              title = "ClearSpeak";
            }
            {
              id = "mathspeak";
              title = "MathSpeak";
            }
            {
              id = "brief";
              title = "MathSpeak Brief";
            }
            {
              id = "superbrief";
              title = "MathSpeak Superbrief";
            }
          ];
        }
      ];
    }
    {
      id = "braille";
      title = "Braille (Nemeth)";
      inherit triggers;
      kinds = [ "text/plain" ];
    }
    (tests.output 10000)
  ];

  example = file: name: {
    inherit name;
    path = "examples/${file}.tex";
    expected = lib.genAttrs [ "formula" "spoken" "braille" ] (output: "examples/${file}.${output}");
  };

  mkPackage =
    pkgs:
    let
      inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) latex-math-worker;
    in
    cp.mkLanguage pkgs {
      id = "latex-math";
      src = pkgs.runCommand "playground-latex-math-files" { } ''
        mkdir -p $out/examples $out/mathmaps
        cp ${latex-math-worker}/worker.js ${root}/latex-math.tmLanguage.json $out/
        cp ${root}/examples/* $out/examples/
        cd ${directory pkgs}
        cp speech-rule-engine/lib/sre.js $out/
        cp speech-rule-engine/lib/mathmaps/{${
          lib.concatStringsSep "," (first ++ lib.attrNames languages)
        }}.json $out/mathmaps/
        for name in ${toString (lib.attrNames (libraries // bundled))}; do
          cp $name/LICENSE $out/''${name##*/}.LICENSE.txt
        done
      '';
      source = {
        name = "Formulas (LaTeX)";
        description = "Formulas written in LaTeX, drawn by the page, said in words as a screen reader says them, in thirteen languages, and written in Nemeth Braille, by Temml and Speech Rule Engine. Formulas alone: no documents, packages or pictures of LaTeX, and no colours, lines or sizes in the drawing.";
        aliases = [ "tex-math" ];
        extensions = [ ".tex" ];
        version = "Temml ${libraries.temml.version}, Speech Rule Engine ${libraries.speech-rule-engine.version}";
        grammar = {
          scopeName = "text.latex-math";
          path = "latex-math.tmLanguage.json";
        };
        editor = {
          comments.line = "%";
          wordChars = "\\";
          quotes = [ ];
        };
        workers = [
          {
            id = "latex-math";
            serves = [
              "lsp"
              "outputs"
            ];
            variants = [
              {
                runtime = "js";
                entry = "worker.js";
                files = [
                  "worker.js"
                  "sre.js"
                ]
                ++ map rules first
                ++ map (name: {
                  path = rules name;
                  lazy = true;
                }) (lib.subtractLists first (lib.attrNames languages));
                policy = "plain";
              }
            ];
          }
        ];
        inherit outputs;
        readsSettings = true;
        groups = [
          {
            id = "overview";
            title = "Overview";
            shows = [
              "formula"
              "spoken"
              "braille"
            ];
          }
        ];
        examples = [
          (example "quadratic" "The quadratic formula")
          (example "sums" "A sum, an integral, a limit")
          (example "tables" "A matrix, cases and aligned equations")
          (example "commands" "Commands of your own")
          (example "mistakes" "Mistakes" // { status = "error"; })
          {
            name = "Tests";
            path = "examples/tests.tex";
            expected.check = "examples/tests.check.expected";
            tests = "examples/tests.tests.tex";
          }
        ];
        license = "(MIT OR Apache-2.0) AND MIT AND Apache-2.0";
      };
    };
in
{
  flake.engines.latex-math = cp.mkEngine "latex-math" (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      latex-math = mkPackage pkgs;
    in
    {
      # Without what is bundled, whose versions are the engine's choice.
      inherit (fetched pkgs libraries) toolchains;

      packages = {
        inherit latex-math;
        latex-math-worker = config.npmTask {
          name = "latex-math-worker";
          files = [
            (lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".check.ts" f.name) root)
            ../../languages/show.ts
            tests.shared
          ];
          script = ''
            cp -r ${directory pkgs} languages/latex-math/node_modules
            node languages/latex-math/build.ts $TMPDIR/worker
          '';
          installPhase = "cp -r $TMPDIR/worker $out";
        };
      };

      checks = {
        latex-math-conformance = cp.checkLanguage pkgs latex-math {
          invalid.text = "\\frac{1}{2\n";
          diagnostic.text = "\\frac{1}{2\n";
          hover = {
            text = "\\alpha + \\beta\n";
            line = 0;
            character = 2;
            contains = "alpha";
          };
          completion = {
            text = "\\fr";
            line = 0;
            character = 3;
            label = "\\frac";
          };
          wordCompletion = {
            text = "x = \\alp";
            line = 0;
            character = 8;
            label = "\\alpha";
          };
        };
        latex-math-behaviour = config.npmTask {
          name = "latex-math-behaviour";
          full = true;
          files = [ (root + "/behaviour.check.ts") ];
          script = "node languages/latex-math/behaviour.check.ts ${latex-math}";
        };
      };
    };
}
