# The Scheme language package (languages/scheme, the framework's docs/plan.md D48):
#
#   packages.scheme              the package directory: manifest.json, the two
#                                workers, Chibi-Scheme as WebAssembly with its
#                                libraries, the grammar and the examples
#   packages.scheme-workers      lsp.js and run.js, the two workers bundled
#   packages.scheme-chibi-wasm   chibi.js and chibi.wasm (_scheme/chibi.nix)
#   packages.scheme-library      lib.json: Chibi's Scheme libraries and
#                                miniKanren as one file
#   checks.scheme-conformance    the conformance kit: a diagnostic, hover and
#                                completion, every example, cancellation
#   checks.scheme-input          a stdin line and an argument reach the program, no run shares
#                                an interpreter, errors with their calls, continuations, imports, a
#                                full heap (languages/scheme/input.check.ts)
#   checks.scheme-tests          a page's tests: their verdicts, an error, a loop
#                                (languages/scheme/tests.check.ts)
#   checks.scheme-minikanren     faster-miniKanren's own tests on the library
#                                (languages/scheme/minikanren.check.ts)
#   checks.scheme-libraries      a library of nixpkgs' and one of the site's own in a run and in the
#                                editor; one with a C part, and one with an error, stop the build
#                                (./_libraries-check.nix)
#
# `engines.scheme pkgs { libraries = [ "lassik-string-inflection" ]; sources = { mine = ./mine; }; }'
# adds R7RS libraries (./_libraries.nix, docs/plan.md L61, L62), which `import' finds: names in
# nixpkgs' `akkuPackages' (the packages of Akku and Snow), packages like them, or sources; and files or
# directories of `.sld' files. Each is a file of the package's, `libraries/<name>.json', with its text
# and what the editor tells of its names (languages/scheme/library.ts).
#
# Two workers (the framework's docs/protocol.md §3), the same interpreter in both:
#   lsp   diagnostics, hover and completion: the reader for syntax errors,
#         and Chibi to expand and analyse each form without running it
#   run   the `run`, `check` and `expand` outputs: Chibi evaluates the program, or
#         the program and the page's tests
# Two, not one, so that a program that never ends restarts the runner and not
# the editor's diagnostics. Each worker loads its own copy of the module (the
# browser fetches the files once).
#
# Pinned: Chibi-Scheme 0.12 by tag and hash (BSD-3-Clause), faster-miniKanren by
# commit and hash (MIT, docs/plan.md L41), Emscripten from nixpkgs. The runtime
# evaluates no JavaScript, so the policy is `wasm`.
# Moving Chibi is a decision: edit the version and hash in _scheme/chibi.nix,
# then check the driver (languages/scheme/driver.scm) against the new
# interpreter.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/scheme;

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
      "application/vnd.playground.diagnostics+json"
    ];
    timeoutMs = 20000;
  };
  expandOutput = {
    id = "expand";
    title = "Expanded";
    triggers = [ "demand" ];
    needs = "position";
    kinds = [
      "application/vnd.playground.code+json"
      "text/plain"
      "application/vnd.playground.diagnostics+json"
    ];
  };

  tests = import ./_tests.nix;

  outputs = [
    runOutput
    (tests.output 20000)
    expandOutput
  ];

  chibiFiles = [
    "chibi.js"
    "chibi.wasm"
    "lib.json"
  ];

  mkPackage =
    pkgs:
    {
      libraries ? [ ],
      sources ? { },
    }:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system}) scheme-workers scheme-chibi-wasm scheme-library;
      added = import ./_libraries.nix { inherit lib pkgs; } {
        language = "scheme";
        inherit libraries sources;
        set = pkgs.akkuPackages;
        setName = "pkgs.akkuPackages";
        # Not what gives R7RS and the SRFIs to an R6RS Scheme: Chibi has them.
        needs =
          library:
          lib.filter (
            needed:
            !(lib.elem (needed.pname or "") [
              "akku-akku-r7rs"
              "akku-chez-srfi"
            ])
          ) (library.propagatedBuildInputs or [ ]);
        scripts = map (name: root + "/${name}") [
          "libraries.ts"
          "library.ts"
          "chibi.ts"
          "driver.scm"
          "program.ts"
          "reader.ts"
          "standard.ts"
        ];
        arguments = [
          "${scheme-chibi-wasm}"
          "${scheme-library}/lib.json"
        ];
        nodeModules = self.packages.${system}.node-modules-workers;
      };
      source = {
        name = "Scheme";
        description = "Scheme (R7RS-small), run by Chibi-Scheme built to WebAssembly in your browser, with its standard libraries and miniKanren. A program that begins with an import has only what it imports, as in a file; one without has all of R7RS. Macro expansion, and syntax errors and unbound names as you type.";
        aliases = [
          "r7rs"
          "chibi"
        ];
        extensions = [
          ".scm"
          ".sld"
        ];
        version = "Chibi-Scheme 0.12";
        grammar = {
          scopeName = "source.scheme";
          path = "scheme.tmLanguage.json";
        };
        editor = {
          comments = {
            line = ";";
            block = [
              "#|"
              "|#"
            ];
          };
          # Chibi reads `[` and `]` as symbols, not as parentheses.
          brackets = [
            [
              "("
              ")"
            ]
          ];
          indentUnit = "  ";
          wordChars = "!$%&*/:<=>?^~+-.";
        };
        workers = [
          {
            id = "lsp";
            serves = [ "lsp" ];
            variants = [
              {
                runtime = "wasm";
                entry = "lsp.js";
                files = [ "lsp.js" ] ++ chibiFiles ++ added.files [ ".json" ];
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
                ]
                ++ chibiFiles
                ++ added.files [ ".json" ];
                policy = "wasm";
              }
            ];
          }
        ];
        inherit outputs;
        examples = [
          {
            name = "A save point, by call/cc";
            path = "examples/save.scm";
            expected = "examples/save.expected";
          }
          {
            name = "Rhythms by Euclid's rule";
            path = "examples/rhythm.scm";
            expected = "examples/rhythm.expected";
          }
          {
            name = "Truth tables, by a macro";
            path = "examples/macro.scm";
            expected = "examples/macro.expected";
          }
          {
            name = "Who is seen first by the doctor";
            path = "examples/records.scm";
            expected = "examples/records.expected";
          }
          {
            name = "An unbound variable";
            path = "examples/error.scm";
            expected = "examples/error.expected";
            status = "error";
          }
          {
            name = "An unbalanced parenthesis";
            path = "examples/unbalanced.scm";
            expected = "examples/unbalanced.expected";
            status = "error";
          }
          {
            name = "miniKanren: a program that prints itself";
            path = "examples/minikanren.scm";
            expected = "examples/minikanren.expected";
          }
          {
            name = "Is it a haiku? From the input";
            path = "examples/input.scm";
            expected = "examples/input.expected";
            stdin = "examples/input.stdin";
          }
          (tests.example "scm")
        ];
        # The package's own code (MIT OR Apache-2.0), Chibi-Scheme (BSD-3-Clause), and
        # Emscripten's runtime and C library in the module (MIT), and faster-miniKanren (MIT).
        license = "(MIT OR Apache-2.0) AND BSD-3-Clause AND MIT AND SunPro";
      };
      src = pkgs.runCommand "playground-scheme-files" { } ''
        mkdir -p $out/examples
        cp ${scheme-workers}/{lsp,run}.js $out/
        cp ${scheme-chibi-wasm}/{chibi.js,chibi.wasm,*.LICENSE} $out/
        cp ${(import ./_musl.nix { inherit pkgs; }).emscripten} $out/musl.LICENSE
        cp ${scheme-library}/{lib.json,faster-minikanren.LICENSE} $out/
        cp ${root}/scheme.tmLanguage.json $out/
        cp ${root}/examples/* $out/examples/
        cp -r ${added.built}/. $out/
      '';
    in
    cp.mkLanguage pkgs {
      id = "scheme";
      inherit src source;
    }
    // {
      libraries = added.built;
    };
in
{
  flake.engines.scheme = cp.mkEngine "scheme" mkPackage;

  perSystem =
    {
      config,
      pkgs,
      ...
    }:
    let
      chibi = import ./_scheme/chibi.nix {
        inherit pkgs;
        inherit (config) nodejs;
        sources = lib.fileset.toSource {
          root = ../..;
          fileset = lib.fileset.unions [
            (root + "/pack-library.ts")
            (root + "/libraries")
          ];
        };
      };
      scheme = mkPackage pkgs { };
    in
    {
      toolchains.chibi-scheme = {
        source = "https://github.com/ashinn/chibi-scheme";
        languages = [ "scheme" ];
        tag = "*";
      };
      toolchains.faster-minikanren = {
        source = "https://github.com/michaelballantyne/faster-minikanren";
        languages = [ "scheme" ];
        version = chibi.minikanrenSource.rev;
        branch = "master";
      };

      packages = {
        scheme-chibi-wasm = chibi.wasm;
        scheme-library = chibi.library;

        scheme-workers = config.npmTask {
          name = "scheme-workers";
          files = [
            (lib.fileset.fileFilter (
              f: (f.hasExt "ts" || f.hasExt "scm") && !lib.hasSuffix ".test.ts" f.name
            ) root)
            ../../languages/ended.ts
            ../../languages/own-names.ts
            tests.shared
            ../../languages/libraries.ts
          ];
          script = "node languages/scheme/build.ts $TMPDIR/workers";
          installPhase = "cp -r $TMPDIR/workers $out";
        };

        inherit scheme;
      };

      checks = {
        scheme-conformance = cp.checkLanguage pkgs scheme {
          diagnostic.text = ''(display "hi"'' + "\n";
          definition = {
            text = "(define (double n) (* 2 n))\n(display (double 2))\n";
            line = 1;
            character = 11;
            target = {
              line = 0;
              character = 9;
            };
          };
          hover = {
            text = ";; Two times n.\n(define (double n) (* 2 n))\n(display (double 2))\n";
            line = 2;
            character = 11;
            contains = "Two times n.\n\nA procedure.";
          };
          completion = {
            text = "(disp\n";
            line = 0;
            character = 5;
            label = "display";
          };
        };

        scheme-tests = tests.check config {
          id = "scheme";
          package = scheme;
        };

        scheme-input = config.npmTask {
          name = "scheme-input";
          full = true;
          files = [
            (root + "/input.check.ts")
            (root + "/../late-lines.check.ts")
          ];
          script = "node languages/scheme/input.check.ts ${scheme}";
        };

        scheme-libraries = import ./_libraries-check.nix { inherit config lib pkgs; } {
          language = "scheme";
          package = self.engines.scheme pkgs {
            libraries = [ "lassik-string-inflection" ];
            sources.greeting = root + "/fixtures/greeting";
          };
          program = ''
            (import (scheme base) (scheme write) (lassik string-inflection) (greeting polite))
            (display (string-inflection-underscore "goodDayAda"))
            (newline)
            (display (hello "Ada"))
            (newline)
            (display (twice "ho"))
            (newline)
          '';
          prints = ''
            good_day_ada
            Good day, Ada!
            hoho
          '';
          hover = {
            "hello \"" = "Greets someone by name.";
            "string-inflection-underscore \"" = "(lassik string-inflection)";
            "polite))" = "`twice`";
            "twice \"ho" = "(twice text)\n\nThe text, two times.";
          };
          completion = {
            "(display (hel" = "hello";
            "(string-inflection-und" = "string-inflection-underscore";
          };
          missing = {
            program = "(import (scheme base) (nothere now))\n";
            message = "couldn't find import: (nothere now). This playground has (lassik string-inflection), (greeting polite), besides Chibi's own";
          };
          refused = [
            {
              package = self.engines.scheme pkgs { sources.native = root + "/fixtures/native.sld"; };
              message = "native: it has a C part (native), which the Chibi of a page cannot load";
            }
            {
              package = self.engines.scheme pkgs { sources.broken = root + "/fixtures/broken.sld"; };
              message = "broken: its (broken) does not load: ";
            }
          ];
        };

        scheme-minikanren = config.npmTask {
          name = "scheme-minikanren";
          full = true;
          files = [ (root + "/minikanren.check.ts") ];
          script = "node languages/scheme/minikanren.check.ts ${scheme} ${chibi.minikanrenSource}";
        };
      };
    };
}
