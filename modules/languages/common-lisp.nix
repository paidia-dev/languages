# The Common Lisp language package (languages/common-lisp, docs/plan.md L59): Embeddable Common
# Lisp, its interpreter and its compiler to bytecode, built to WebAssembly with ECL's own target
# for Emscripten:
#
#   engines.common-lisp pkgs { id ? ; name ? ; aliases ? ; sources ? { }; }
#       The package directory built by `lib.mkLanguage'. `sources' maps the name of a library of the
#       site's own to its file, `{ mine = ./mine.lisp; }': compiled to ECL's bytecode by the ECL of
#       the package, for `(require "mine")', which a library uses for another one too.
#   packages.common-lisp             that: manifest.json, the workers, ECL, the grammar and the
#                                    examples, with their licences
#   packages.common-lisp-library     ECL, its numbers and its collector, compiled (_common-lisp/ecl.nix)
#   packages.common-lisp-ecl         ecl.js and ecl.wasm: those, linked with what the workers call
#                                    (languages/common-lisp/playground.c); the notices
#   packages.common-lisp-words       words.json: ECL's names with their parameters and documentation
#                                    strings, asked of ECL itself, for the editor
#   packages.common-lisp-workers     lsp.js, run.js and program.js, bundled
#   packages.common-lisp-grammar     the grammar, from Shiki
#   checks.common-lisp-conformance   the conformance kit: errors, hover, completion, a definition,
#                                    every example
#   checks.common-lisp-behaviour     what the kit does not ask (languages/common-lisp/behaviour.check.ts):
#                                    values, errors and their places, runs apart, a full memory, and
#                                    an editor that runs nothing
#   checks.common-lisp-input         the reader's input and arguments
#   checks.common-lisp-libraries     a package with libraries of a site's own, and one that ECL refuses
#   checks.common-lisp-native        programs print here what ECL prints natively, floats and their
#                                    errors above all
#   checks.common-lisp-ansi          the test suite of the ANSI standard, but for its chapters on files:
#                                    no test fails that passes natively
#
# Two workers (the framework's docs/protocol.md §3) on the same files:
#   lsp   reads and compiles each form of the document and evaluates none but `defpackage',
#         `in-package' and the `require' of a library of the site's own.
#   run   runs each program in a worker of its own, program.js, which ends with the run.
#
# ECL is a WebAssembly module and evaluates no JavaScript, so the policy is `wasm'.
#
# What is pinned and why: ECL 26.5.5, the newest release, by its hash, from the project's own server.
# Moving it is a decision: nixpkgs' `ecl' must have the same version, for it compiles the Lisp parts;
# then the patch, the driver and the native check say what changed.
#
# Licences: ECL is LGPL-2.1-or-later, parts of it LGPL-2.0-or-later; in it GMP (LGPL-2.1-or-later),
# the Boehm-Demers-Weiser collector (Boehm-GC), `loop' (MIT's and Symbolics' notices), `defpackage'
# (Boeing's), `format' and the pretty printer (public domain, from CMU Common Lisp), Unicode's data
# (Unicode-3.0), the Mersenne Twister (BSD-3-Clause); musl and Emscripten's runtime are MIT, and so is
# the grammar; LLVM's compiler-rt, which computes long doubles, is Apache-2.0 WITH LLVM-exception.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/common-lisp;

  ecl = pkgs: import ./_common-lisp/ecl.nix { inherit lib pkgs root; };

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
  ]
  ++
    map
      (output: {
        inherit (output) id title;
        triggers = [ "demand" ];
        needs = "position";
        kinds = [
          "application/vnd.playground.code+json"
          "text/plain"
          "text/x-ansi"
        ];
        timeoutMs = 20000;
      })
      [
        {
          id = "expand";
          title = "Expanded";
        }
        {
          id = "bytecode";
          title = "Bytecode";
        }
      ];

  # libraries.json, words.json and each library's bytecode.
  mkLibraries =
    pkgs: sources:
    let
      inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) common-lisp-ecl common-lisp-words;
      wrong = lib.filter (name: builtins.match "[a-z0-9][a-z0-9._-]*" name == null) (
        lib.attrNames sources
      );
      scripts = lib.fileset.toSource {
        inherit root;
        fileset = lib.fileset.unions (
          map (file: root + "/${file}") [
            "ask-words.ts"
            "driver.lisp"
            "ecl.ts"
            "library.ts"
            "node.ts"
            "words.lisp"
            "words.ts"
          ]
        );
      };
      files = pkgs.linkFarm "common-lisp-sources" (
        lib.mapAttrsToList (name: path: {
          name = "${name}.lisp";
          inherit path;
        }) sources
      );
    in
    lib.throwIf (wrong != [ ])
      "common-lisp: the name of a library is of small letters, digits, dots and hyphens, not ${toString wrong}"
      (
        pkgs.runCommand "common-lisp-libraries" { nativeBuildInputs = [ pkgs.nodejs_26 ]; } ''
          mkdir $out
          node ${scripts}/library.ts ${common-lisp-ecl} ${scripts}/driver.lisp ${common-lisp-words} \
            ${files} $out
        ''
      );

  mkPackage =
    pkgs:
    {
      sources ? { },
    }:
    let
      libraries = mkLibraries pkgs sources;
      engine = [
        "ecl.js"
        "ecl.wasm"
        "driver.lisp"
        "help.doc"
        "libraries.json"
      ]
      ++ map (name: "${name}.fasc") (lib.attrNames sources);
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system})
        common-lisp-ecl
        common-lisp-workers
        common-lisp-grammar
        ;
      source = {
        name = "Common Lisp";
        version = "ECL ${common-lisp-ecl.version}";
        description = "Embeddable Common Lisp ${common-lisp-ecl.version}, a Lisp of the ANSI standard, as WebAssembly, in your browser. A run evaluates the program form by form and shows the values that say something. Its compiler makes bytecode, as there is no C compiler; threads, sockets and ASDF are not there. Arguments are in ext:*unprocessed-ecl-command-args*, after the program's name.";
        aliases = [
          "lisp"
          "cl"
          "ecl"
        ];
        extensions = [
          ".lisp"
          ".lsp"
          ".cl"
        ];
        grammar = {
          scopeName = "source.commonlisp";
          path = "common-lisp.tmLanguage.json";
        };
        editor = {
          comments = {
            line = ";";
            block = [
              "#|"
              "|#"
            ];
          };
          brackets = [
            [
              "("
              ")"
            ]
          ];
          indentUnit = "  ";
          # `*print-case*', `ext:quit', `1+', `char/=', `&key', `string<='
          wordChars = "-*+/<>=:&%!?$.";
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
                  "words.json"
                ]
                ++ engine;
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
                  "program.js"
                ]
                ++ engine;
                policy = "wasm";
                features = [ "input" ];
              }
            ];
          }
        ];
        inherit outputs;
        examples =
          map
            (
              { name, file, ... }@example:
              {
                inherit name;
                path = "examples/${file}.lisp";
                expected = "examples/${file}.expected";
              }
              // lib.intersectAttrs {
                status = null;
                stdin = null;
              } example
            )
            [
              {
                name = "Every number leads to four";
                file = "four";
              }
              {
                name = "The life of a cat, by a macro";
                file = "machine";
              }
              {
                name = "When two animals meet";
                file = "meeting";
              }
              {
                name = "Spoiled ballots, and restarts";
                file = "restarts";
              }
              {
                name = "A calculator without rounding, from the input";
                file = "input";
                stdin = "examples/input.stdin";
              }
              {
                name = "The average of nothing, an error with its calls";
                file = "error";
                status = "error";
              }
            ];
        license = "(MIT OR Apache-2.0) AND LGPL-2.1-or-later AND LGPL-2.0-or-later AND Boehm-GC AND LicenseRef-MIT-Symbolics-Loop AND LicenseRef-Boeing-Defpackage AND LicenseRef-Public-Domain AND Unicode-3.0 AND MIT AND BSD-3-Clause AND Apache-2.0 WITH LLVM-exception AND SunPro";
      };
      src = pkgs.runCommand "playground-common-lisp-files" { } ''
        mkdir -p $out/examples
        cp ${common-lisp-workers}/{lsp,run,program}.js $out/
        cp ${common-lisp-ecl}/* $out/
        cp ${libraries}/* $out/
        cp ${common-lisp-grammar}/common-lisp.tmLanguage.json $out/
        cp ${(import ./_grammar-notice.nix { inherit pkgs; } [ "common-lisp" ])} $out/LICENSE.grammar
        cp ${root}/driver.lisp $out/
        cp ${root}/examples/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      id = "common-lisp";
      inherit src source;
    };
in
{
  # What flakeModules.default calls for `paidia.languages.common-lisp'.
  flake.engines.common-lisp = cp.mkEngine "common-lisp" mkPackage;

  perSystem =
    { config, pkgs, ... }:
    let
      common-lisp = mkPackage pkgs { };
      files = map (file: root + "/${file}");

      ansiTests = pkgs.fetchFromGitHub {
        owner = "pfdietz";
        repo = "ansi-test";
        rev = "6e3f70002559d56d3e4a6f0b8ddcc083d202f066";
        hash = "sha256-MLMB1zDRxnZochLel3eGb9E1oZpyt4WR0ejOEiTbJW0=";
      };
      # All but `files', `pathnames' and `system-construction', which are about a disk.
      chapters = [
        "arrays"
        "characters"
        "conditions"
        "cons"
        "data-and-control-flow"
        "environment"
        "eval-and-compile"
        "hash-tables"
        "iteration"
        "misc"
        "numbers"
        "objects"
        "packages"
        "printer"
        "reader"
        "sequences"
        "streams"
        "strings"
        "structures"
        "symbols"
        "types-and-classes"
      ];
    in
    {
      toolchains.ecl = {
        source = "https://gitlab.com/embeddable-common-lisp/ecl";
        languages = [ "common-lisp" ];
        tag = "*";
      };

      packages = {
        inherit common-lisp;
        common-lisp-library = (ecl pkgs).library;
        common-lisp-ecl = (ecl pkgs).module;

        common-lisp-words = config.npmTask {
          name = "common-lisp-words";
          files = files [
            "ask-words.ts"
            "driver.lisp"
            "ecl.ts"
            "node.ts"
            "words-json.ts"
            "words.lisp"
            "words.ts"
          ];
          script = "node languages/common-lisp/words-json.ts ${config.packages.common-lisp-ecl} languages/common-lisp/driver.lisp $TMPDIR/words.json";
          installPhase = "cp $TMPDIR/words.json $out";
        };

        common-lisp-workers = config.npmTask {
          name = "common-lisp-workers";
          files = [
            ../../languages/ended.ts
            ../../languages/gather.ts
            ../../languages/nested.ts
            ../../languages/scheme/reader.ts
          ]
          ++ files [
            "build.ts"
            "ecl.ts"
            "execute.ts"
            "libraries.ts"
            "lsp.ts"
            "names.ts"
            "places.ts"
            "program.ts"
            "reader.ts"
            "run.ts"
            "words.ts"
          ];
          script = "node languages/common-lisp/build.ts $TMPDIR/workers";
          installPhase = "cp -r $TMPDIR/workers $out";
        };

        common-lisp-grammar = config.npmTask {
          name = "common-lisp-grammar";
          sources = config.fileSets.npm;
          files = [ (root + "/grammar.ts") ];
          script = "node languages/common-lisp/grammar.ts $TMPDIR/grammar";
          installPhase = "cp -r $TMPDIR/grammar $out";
        };
      };

      checks = {
        common-lisp-conformance = cp.checkLanguage pkgs common-lisp {
          invalid.text = "(print (+ 1 2)\n";
          diagnostic.text = "(defun twice (x) (* 2 y))\n";
          hover = {
            text = "(mapcar #'1+ '(1 2))\n";
            line = 0;
            character = 3;
            contains = "N-th element";
          };
          completion = {
            text = "(string-up\n";
            line = 0;
            character = 10;
            label = "string-upcase";
          };
          wordCompletion = {
            text = "(string-upc\n";
            line = 0;
            character = 11;
            label = "string-upcase";
          };
          definition = {
            text = "(defun area (w h) \"The area.\" (* w h))\n(area 2 3)\n";
            line = 1;
            character = 3;
            target = {
              line = 0;
              character = 7;
            };
          };
        };

        common-lisp-behaviour = config.npmTask {
          name = "common-lisp-behaviour";
          full = true;
          files = files [ "behaviour.check.ts" ];
          script = "node languages/common-lisp/behaviour.check.ts ${common-lisp}";
        };

        common-lisp-input = config.npmTask {
          name = "common-lisp-input";
          full = true;
          files = files [ "input.check.ts" ];
          script = "node languages/common-lisp/input.check.ts ${common-lisp}";
        };

        common-lisp-libraries =
          let
            library = name: root + "/libraries/${name}.lisp";
            withLibraries = self.engines.common-lisp pkgs {
              id = "common-lisp-libraries";
              sources = lib.genAttrs [ "endings" "greetings" ] library;
            };
            broken.broken = pkgs.writeText "broken.lisp" "(defun f (x) (undefined-macro (x))\n";
            refused = pkgs.testers.testBuildFailure (mkLibraries pkgs broken);
          in
          config.npmTask {
            name = "common-lisp-libraries";
            full = true;
            files = files [ "libraries.check.ts" ];
            script = ''
              node languages/common-lisp/libraries.check.ts ${withLibraries}
              grep "The library broken does not build: " ${refused}/testBuildFailure.log
            '';
            # For the binary cache (modules/dev/cache.nix).
            passthru.sites = [
              withLibraries
              (mkPackage pkgs { sources = broken; })
            ];
          };

        common-lisp-native = config.npmTask {
          name = "common-lisp-native";
          full = true;
          files = files [
            "native"
            "native.check.ts"
          ];
          nativeBuildInputs = [ pkgs.ecl ];
          script = ''
            mkdir $TMPDIR/native
            for program in languages/common-lisp/native/*.lisp; do
              ecl --norc --eval '(ext:install-bytecodes-compiler)' --shell $program < /dev/null \
                > $TMPDIR/native/$(basename $program .lisp).out
            done
            node languages/common-lisp/native.check.ts ${common-lisp} $TMPDIR/native
          '';
        };

        common-lisp-ansi = config.npmTask {
          name = "common-lisp-ansi";
          files = files [
            "ansi.check.ts"
            "ansi.lisp"
            "driver.lisp"
            "ecl.ts"
            "node.ts"
          ];
          nativeBuildInputs = [ pkgs.ecl ];
          script = ''
            # Some tests write files, beside the suite.
            export HOME=$TMPDIR
            cp -r ${ansiTests} $TMPDIR/suite
            chmod -R u+w $TMPDIR/suite
            for chapter in ${toString chapters}; do
              (cd $TMPDIR/suite; ecl --norc --shell $OLDPWD/languages/common-lisp/ansi.lisp $chapter) \
                < /dev/null >> $TMPDIR/native.log 2>&1 || { tail -n 40 $TMPDIR/native.log; exit 1; }
            done
            node languages/common-lisp/ansi.check.ts ${config.packages.common-lisp-ecl} \
              languages/common-lisp/driver.lisp ${ansiTests} $TMPDIR/native.log ${toString chapters}
          '';
        };
      };
    };
}
