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
#   checks.scheme-examples       the examples again, as the kit does not count
#                                them separately
#   checks.scheme-input          a stdin line and an argument reach the program, no run shares
#                                an interpreter, and an error's line is the reader's
#                                (languages/scheme/input.check.ts)
#   checks.scheme-minikanren     faster-miniKanren's own tests on the library
#                                (languages/scheme/minikanren.check.ts)
#
# Two workers (the framework's docs/protocol.md §3), the same interpreter in both:
#   lsp   diagnostics, hover and completion: the reader for syntax errors,
#         and Chibi to expand and analyse each form without running it
#   run   the `run` and `expand` outputs: Chibi evaluates the program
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

  chibiFiles = [
    "chibi.js"
    "chibi.wasm"
    "lib.json"
  ];

  mkPackage =
    pkgs:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system}) scheme-workers scheme-chibi-wasm scheme-library;
      source = {
        name = "Scheme";
        description = "Scheme (R7RS-small), run by Chibi-Scheme built to WebAssembly in your browser, with its standard libraries and miniKanren. Macro expansion, and syntax errors and unbound names as you type.";
        aliases = [
          "r7rs"
          "chibi"
        ];
        extensions = [
          ".scm"
          ".sld"
        ];
        version = "0.12";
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
                files = [ "lsp.js" ] ++ chibiFiles;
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
                ]
                ++ chibiFiles;
                policy = "wasm";
              }
            ];
          }
        ];
        outputs = [
          runOutput
          expandOutput
        ];
        examples = [
          {
            name = "Hello, world";
            path = "examples/hello.scm";
            expected = "examples/hello.expected";
          }
          {
            name = "Recursion on lists";
            path = "examples/lists.scm";
            expected = "examples/lists.expected";
          }
          {
            name = "A macro";
            path = "examples/macro.scm";
            expected = "examples/macro.expected";
          }
          {
            name = "A record type and SRFI 1";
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
            name = "Input and arguments";
            path = "examples/input.scm";
            expected = "examples/input.expected";
          }
        ];
        # The package's own code (MIT OR Apache-2.0), Chibi-Scheme (BSD-3-Clause), and
        # Emscripten's runtime and C library in the module (MIT), and faster-miniKanren (MIT).
        license = "(MIT OR Apache-2.0) AND BSD-3-Clause AND MIT";
      };
      src = pkgs.runCommand "playground-scheme-files" { } ''
        mkdir -p $out/examples
        cp ${scheme-workers}/{lsp,run}.js $out/
        cp ${scheme-chibi-wasm}/{chibi.js,chibi.wasm,*.LICENSE} $out/
        cp ${scheme-library}/{lib.json,faster-minikanren.LICENSE} $out/
        cp ${root}/scheme.tmLanguage.json $out/
        cp ${
          pkgs.writeText "config.json" (
            builtins.toJSON {
              outputs = [
                runOutput
                expandOutput
              ];
            }
          )
        } $out/config.json
        cp ${root}/examples/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      id = "scheme";
      inherit src source;
    };
in
{
  flake.engines.scheme = cp.mkEngine "scheme" (pkgs: { }: mkPackage pkgs);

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
      scheme = mkPackage pkgs;
    in
    {
      packages = {
        scheme-chibi-wasm = chibi.wasm;
        scheme-library = chibi.library;

        scheme-workers = config.npmTask {
          name = "scheme-workers";
          files = [
            (lib.fileset.fileFilter (
              f: (f.hasExt "ts" || f.hasExt "scm") && !lib.hasSuffix ".test.ts" f.name
            ) root)
          ];
          script = "node languages/scheme/build.ts $TMPDIR/workers";
          installPhase = "cp -r $TMPDIR/workers $out";
        };

        inherit scheme;
      };

      checks = {
        scheme-conformance = cp.checkLanguage pkgs scheme {
          diagnostic.text = ''(display "hi"'' + "\n";
          hover = {
            text = "(display (car '(1 2)))\n";
            line = 0;
            character = 3;
            contains = "display";
          };
          completion = {
            text = "(disp\n";
            line = 0;
            character = 5;
            label = "display";
          };
        };
        scheme-examples = cp.checkLanguage pkgs scheme { };

        scheme-input = config.npmTask {
          name = "scheme-input";
          full = true;
          files = [ (root + "/input.check.ts") ];
          script = "node languages/scheme/input.check.ts ${scheme}";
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
