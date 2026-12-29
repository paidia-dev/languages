# The OCaml language package (languages/ocaml, the framework's docs/plan.md D8, D19, D20):
#
#   engines.ocaml pkgs { id ? "ocaml"; name ? "OCaml"; aliases ? [ "ml" ]; libraries ? [ ]; sources ? { }; }
#       The package directory built by `lib.mkLanguage', with the extra
#       libraries linked into the toplevel and visible to the language
#       server. `sources' maps a name to
#       a directory holding a dune library, of the site's own code
#       (_ocaml/local-sources.nix; OxCaml takes the same). A library is a derivation that installs a findlib package
#       (nixpkgs' ocamlPackages.*, or your own); its findlib names are its
#       `passthru.libraries', else its `pname'
#       (without nixpkgs' `ocaml<version>-' prefix). A site that wants
#       several OCaml engines, each with its own libraries, gives each its
#       own `id', `name' and `aliases' (D62); the toplevel names the language
#       of its answers after its `id'.
#   packages.ocaml
#       That, with no extra library.
#   lib.ocamlCheck pkgs, packages.ocaml-check
#       The Check library (languages/ocaml/check) as the findlib package
#       `playground-check' (module `Check'), built with `pkgs.ocamlPackages',
#       for a site's native OCaml: the same Check API its exercises' tests
#       use in the reader's toplevel (the framework's docs/plan.md D60).
#   checks.ocaml-conformance
#       The conformance kit on it, in both toplevel variants: a diagnostic, a hover,
#       a completion, and every example against its `.expected' file.
#   checks.ocaml-remote-conformance
#       The same, with the workers hosted under Node by a loopback remote (D71).
#   checks.ocaml-exercises
#       The exercise harness (the framework's packages/conformance/exercises.ts) on a fixture:
#       a cell, and an exercise whose template fails and solution passes.
#   checks.ocaml-exercises-catch
#       The harness fails on a fixture whose template passes its checks, and on a
#       hidden definition followed by the reader's top-level expression, which
#       the manifest's `document.terminator' (`;;') keeps two phrases (D67).
#   checks.ocaml-check-native
#       A program linked against `ocaml-check' builds and gives its verdicts.
#   checks.ocaml-behaviour
#       What the kit does not ask (languages/ocaml/behaviour.check.ts): fresh
#       environments, context files, errors with their places, exceptions,
#       how a run ends, files, the width of an int, a recursion without an end,
#       Check and QCheck, what Merlin answers.
#   checks.ocaml-session
#       What the runs of one session share and what is kept from the others,
#       Stop and a time limit in a session, 200 runs with level memory, in
#       both toplevel variants (languages/ocaml/session.check.ts, L66).
#   checks.ocaml-limits
#       The time limits (languages/ocaml/limits.check.ts): twenty phrases of
#       a second each run, one of six seconds is a timeout that names it and
#       restarts the workers.
#   checks.ocaml-engines
#       Two packages with different ids and libraries (languages/ocaml/
#       engines.check.ts): each sees its own library and not the other's.
#   checks.ocaml-sources
#       A package with a local dune library (languages/ocaml/fixtures/greeting):
#       a program that calls it runs and Merlin knows its types, in both toplevel
#       variants (languages/ocaml/sources.check.ts).
#   checks.ocaml-messages
#       A corpus of erroneous programs (languages/ocaml/messages.check.ts):
#       Merlin's message beside the toplevel's, as a table.
#
# What is built, from languages/ocaml (a dune project; its dune files say how):
#   - the toplevel twice: wasm_of_ocaml (`--effects=cps': effects without JSPI)
#     and js_of_ocaml, whole-program, with QCheck, Check and the extra
#     libraries linked in. `--toplevel' embeds the interfaces of the units
#     `--export' names, so the toplevel fetches nothing. Two patches of their
#     compiler and runtime (_ocaml/compilers.nix) count the depth of a
#     recursion, and let the glue give the page the files of Node
#     (languages/ocaml/files.ts), in memory;
#   - the language server: nixpkgs' merlin-lib compiled by js_of_ocaml
#     (merlin.js), with the interfaces of the standard library, QCheck, Check
#     and the extra libraries, the units the toplevel exports, in packs, `cmis/*.bin`
#     (lsp/pack.ts). Embedded in the script they would take 2.5 times their
#     size, and Cloudflare Workers static assets refuse a file over 25 MiB
#     (the framework's packages/build/assemble.ts). The worker's entry, lsp.js, loads the packs
#     into js_of_ocaml's file system, then Merlin;
#   - the workers' glue (the toplevel's JSON-RPC, the framework's packages/worker; the language
#     server's loader), bundled by Vite (`packages.ocaml-glue', one module per
#     system, whatever the libraries).
# The OCaml compiler's store path is blanked out of the output
# (remove-references-to), so that a site that serves the package does not
# carry the compiler's closure.
{
  cp,
  lib,
  self,
  ...
}:
let
  tests = import ./_tests.nix;
  root = ../../languages/ocaml;

  # The checks of the toplevel's behaviour and what they import (harness.ts is
  # shared with OxCaml's checks). They run as npm tasks: `@paidia/core' is
  # in node_modules (node-modules.nix).
  behaviourFiles = [
    (root + "/behaviour.check.ts")
    (root + "/limits.check.ts")
    (root + "/engines.check.ts")
    (root + "/messages.check.ts")
    (root + "/session.check.ts")
    (root + "/sources.check.ts")
    (root + "/fixtures")
    (root + "/harness.ts")
    ../../languages/sessions.ts
  ];

  # The findlib names a library installs: its `passthru.libraries', else its
  # pname without nixpkgs' `ocaml<version>-' prefix (`ocaml5.5.2-fmt' is `fmt').
  findlibNames =
    library:
    library.passthru.libraries or [
      (builtins.elemAt (builtins.match "(ocaml[0-9.]+-)?(.*)" (library.pname or library.name)) 1)
    ];

  mkOcamlEngine =
    pkgs:
    {
      id ? "ocaml",
      name ? "OCaml",
      aliases ? [ "ml" ],
      libraries ? [ ],
      sources ? { },
    }:
    let
      ocamlPackages = pkgs.ocamlPackages.overrideScope (import ./_ocaml/compilers.nix);
      names = lib.concatMap findlibNames libraries;
      local = import ./_ocaml/local-sources.nix { inherit lib pkgs; } sources;

      dune = lib.fileset.toSource {
        inherit root;
        fileset = lib.fileset.unions [
          (root + "/dune-project")
          (root + "/libraries.txt")
          (root + "/session")
          (root + "/check")
          (root + "/program")
          (root + "/toplevel")
          (root + "/toplevel-wasm")
          (root + "/lsp")
        ];
      };

      engine = pkgs.stdenv.mkDerivation {
        pname = "playground-ocaml-engine";
        version = "0.1.0";
        src = dune;
        strictDeps = true;
        nativeBuildInputs = [
          ocamlPackages.ocaml
          ocamlPackages.findlib
          ocamlPackages.dune_3
          ocamlPackages.js_of_ocaml-compiler
          ocamlPackages.js_of_ocaml-toplevel # jsoo_listunits
          ocamlPackages.wasm_of_ocaml-compiler
          pkgs.binaryen # wasm_of_ocaml runs its tools
          pkgs.nodejs_26 # lsp/pack.ts
          pkgs.removeReferencesTo
        ];
        buildInputs = [
          ocamlPackages.js_of_ocaml
          ocamlPackages.js_of_ocaml-toplevel
          ocamlPackages.wasm_of_ocaml-compiler
          ocamlPackages.qcheck-core
          ocamlPackages.merlin-lib
        ]
        ++ libraries;
        postPatch = ''
          install -m644 ${
            pkgs.writeText "libraries.txt" (lib.concatMapStrings (n: "${n}\n") names)
          } libraries.txt
          substituteInPlace toplevel/dune toplevel-wasm/dune \
            --replace-fail '; @libraries@' ${
              lib.escapeShellArg (lib.concatStringsSep " " (names ++ local.names))
            }
          ${local.postPatch}
          substituteInPlace toplevel/toplevel.ml \
            --replace-fail '"" (* @language@ *)' ${lib.escapeShellArg ''"${id}"''}
        '';
        DUNE_CACHE = "disabled";
        buildPhase = ''
          runHook preBuild
          export HOME=$TMPDIR
          dune build --profile release --root . \
            ./toplevel/toplevel.js ./toplevel-wasm/ocaml-wasm.js ./lsp/merlin.js
          runHook postBuild
        '';
        installPhase = ''
          runHook preInstall
          built=_build/default
          mkdir -p $out
          install -m644 $built/toplevel/toplevel.js $out/ocaml-js.js
          install -m644 $built/toplevel-wasm/ocaml-wasm.js $out/ocaml-wasm.js
          mkdir $out/ocaml-wasm.assets
          install -m644 $built/toplevel-wasm/ocaml-wasm.assets/*.wasm $out/ocaml-wasm.assets/
          install -m644 $built/lsp/merlin.js $out/merlin.js
          cp -r $built/lsp/cmis $out/cmis
          chmod -R u+w $out/cmis
          find $out -type f -exec remove-references-to -t ${ocamlPackages.ocaml} {} +
          runHook postInstall
        '';
      };

      source = {
        inherit id name aliases;
        version = ocamlPackages.ocaml.version;
        description = "OCaml in the page: a toplevel with effect handlers, files in memory, Check and QCheck, and Merlin's types, errors and completion. An int has 31 bits (32 in a browser without WebAssembly's garbage collector), so use Int64 for larger numbers.";
        extensions = [ ".ml" ];
        grammar = {
          scopeName = "source.ocaml";
          path = "ocaml.tmLanguage.json";
        };
        editor = {
          comments.block = [
            "(*"
            "*)"
          ];
          indentAfter = [
            "="
            "->"
            "begin"
            "struct"
            "sig"
            "object"
            "function"
            "do"
            "then"
            "else"
            "try"
          ];
          indentUnit = "  ";
          wordChars = "'";
        };
        # A hidden setup or prelude ends with `;;` on a line of its own: a hidden definition
        # and the reader's first expression are then two phrases, not one (D67).
        document.terminator = ";;";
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
                  "merlin.js"
                  "cmis/*.bin"
                ];
                policy = "wasm";
              }
            ];
          }
          {
            id = "toplevel";
            serves = [ "outputs" ];
            variants = [
              {
                runtime = "wasm";
                entry = "toplevel.js";
                files = [
                  "toplevel.js"
                  "ocaml-wasm.js"
                  "ocaml-wasm.assets/*.wasm"
                ];
                probes = [
                  "gc"
                  "exceptions"
                  "tail-calls"
                ];
                policy = "wasm";
              }
              {
                runtime = "js";
                entry = "toplevel.js";
                files = [
                  "toplevel.js"
                  "ocaml-js.js"
                ];
                policy = "eval";
              }
            ];
          }
        ];
        outputs = lib.importJSON (root + "/outputs.json") ++ [ (tests.output 20000) ];
        examples = [
          {
            name = "Three voices sing a round";
            path = "examples/effect.ml";
            expected = "examples/effect.expected";
          }
          {
            name = "How a search pattern works";
            path = "examples/regex.ml";
            expected = "examples/regex.expected";
          }
          {
            name = "The way out of a maze";
            path = "examples/maze.ml";
            expected = "examples/maze.expected";
          }
          {
            name = "Seats for votes, from the input";
            path = "examples/input.ml";
            expected = "examples/input.expected";
            stdin = "examples/input.stdin";
          }
          {
            name = "Tests";
            path = "examples/tests.ml";
            tests = "examples/tests.tests.ml";
            expected.check = "examples/tests.check.expected";
          }
          {
            name = "The floor of a room, a type error";
            path = "examples/type-error.ml";
            expected = "examples/type-error.expected";
            status = "error";
          }
        ];
        # The package's own code; the runtimes of OCaml and js_of_ocaml, and Menhir's (LGPL with
        # OCaml's linking exception); Merlin, csexp, Sedlex and fzstd (MIT); the grammar (Apache-2.0); QCheck
        # (BSD-2-Clause); Yojson (BSD-3-Clause).
        license = "(MIT OR Apache-2.0) AND LGPL-2.1-only WITH OCaml-LGPL-linking-exception AND LGPL-2.0-only WITH OCaml-LGPL-linking-exception AND MIT AND BSD-2-Clause AND BSD-3-Clause AND Apache-2.0";
      };

      licences = import ./_ocaml-licences.nix {
        inherit pkgs;
        id = "ocaml";
        module = "modules/languages/ocaml.nix";
        # Merlin's needs, then those of js_of_ocaml's compiler, which the toplevel holds.
        packages = [
          "merlin-lib"
          "qcheck-core"
          "csexp"
          "menhirLib"
          "sedlex"
          "yojson"
        ];
        fzstd = true;
        changes = import ./_ocaml/patches.nix;
      };

      src = pkgs.runCommand "playground-ocaml-files" { } ''
        mkdir $out
        cp -r ${engine}/. $out/
        cp ${self.packages.${pkgs.stdenv.hostPlatform.system}.ocaml-glue}/{toplevel,lsp}.js $out/
        cp ${root}/ocaml.tmLanguage.json $out/
        cp ${(import ./_grammar-notice.nix { inherit pkgs; } [ "ocaml" ])} $out/LICENSE.grammar
        cp ${licences}/* $out/
        cp -r ${root}/examples $out/
      '';
    in
    cp.mkLanguage pkgs {
      inherit id src source;
    };

in
{
  # What flakeModules.default calls for `paidia.languages.ocaml` (modules/playgrounds.nix).
  flake.engines.ocaml = mkOcamlEngine;

  perSystem =
    {
      config,
      pkgs,
      ...
    }:
    let
      ocaml = mkOcamlEngine pkgs { };

      conformanceOptions = {
        diagnostic.text = ''let x : int = "no"'';
        definition = {
          text = "let double n = 2 * n\nlet y = double 2\n";
          line = 1;
          character = 10;
          target = {
            line = 0;
            character = 4;
          };
        };
        hover = {
          text = "let x = 1 + 2\n";
          line = 0;
          character = 4;
          contains = "int";
        };
        completion = {
          text = "let _ = List.ma";
          line = 0;
          character = 15;
          label = "map";
        };
      };
    in
    {
      toolchains.ocaml = {
        source = "https://github.com/ocaml/ocaml";
        tag = "*";
      };

      packages = {
        inherit ocaml;

        ocaml-check = self.lib.ocamlCheck pkgs;

        ocaml-glue = config.npmTask {
          name = "ocaml-glue";
          files = [
            (root + "/build.ts")
            (root + "/toplevel.ts")
            (root + "/glue.ts")
            (root + "/files.ts")
            ../../languages/ended.ts
            (root + "/lsp.ts")
            (root + "/lsp/pack.ts")
            (root + "/run.ts")
          ];
          script = "node languages/ocaml/build.ts $TMPDIR/glue";
          installPhase = "cp -r $TMPDIR/glue $out";
        };
      };

      checks = {
        ocaml-conformance = cp.checkLanguage pkgs ocaml conformanceOptions;

        ocaml-remote-conformance = cp.checkLanguageRemote pkgs ocaml conformanceOptions;

        ocaml-exercises = cp.checkExercises pkgs {
          package = ocaml;
          src = root + "/fixtures/exercises/ok";
        };

        ocaml-exercises-catch = config.npmTask {
          name = "ocaml-exercises-catch";
          full = true;
          files = [ (root + "/fixtures/exercises") ];
          script = ''
            exercises() { node_modules/.bin/paidia exercises ${ocaml} "$@"; }
            if exercises languages/ocaml/fixtures/exercises/template-passes > out.txt; then
              cat out.txt
              echo "the harness passed an exercise whose template passes its checks" >&2
              exit 1
            fi
            cat out.txt
            grep -q 'exercise add: template: passes 2 checks' out.txt
            # A hidden definition, then the reader's top-level expression (D67). Parsed as
            # one phrase, the template `()` is an argument of the definition and "fails"
            # its checks, so the wrong exercise passes; the setup's `;;` makes two phrases,
            # and the template passes the checks it must fail.
            if exercises languages/ocaml/fixtures/exercises/hidden-definition > out2.txt; then
              cat out2.txt
              echo "the harness passed a hidden definition that the reader's expression is part of" >&2
              exit 1
            fi
            cat out2.txt
            grep -q 'exercise add: template: passes 2 checks' out2.txt
          '';
        };

        ocaml-check-native =
          pkgs.runCommand "check-ocaml-check-native"
            {
              nativeBuildInputs = [
                pkgs.ocamlPackages.ocaml
                pkgs.ocamlPackages.findlib
                pkgs.ocamlPackages.dune_3
                pkgs.stdenv.cc
                config.packages.ocaml-check
              ];
            }
            ''
              cp -r ${root + "/fixtures/native"} native
              chmod -R u+w native
              cd native
              export HOME=$TMPDIR DUNE_CACHE=disabled
              dune build --root . ./main.exe
              ./_build/default/main.exe > out.txt
              diff expected.txt out.txt
              touch $out
            '';

        ocaml-behaviour = config.npmTask {
          name = "ocaml-behaviour";
          full = true;
          files = behaviourFiles;
          script = "node languages/ocaml/behaviour.check.ts ${ocaml}";
        };

        ocaml-session = config.npmTask {
          name = "ocaml-session";
          full = true;
          files = behaviourFiles;
          script = "node languages/ocaml/session.check.ts ${ocaml}";
        };

        ocaml-limits = config.npmTask {
          name = "ocaml-limits";
          full = true;
          files = behaviourFiles;
          script = "node languages/ocaml/limits.check.ts ${ocaml}";
        };

        ocaml-messages = config.npmTask {
          name = "ocaml-messages";
          full = true;
          files = behaviourFiles;
          script = "node languages/ocaml/messages.check.ts ${ocaml} | tee messages.txt";
          installPhase = "cp messages.txt $out";
        };

        # A local dune library (`sources'): a program that uses it runs, and
        # Merlin knows it, in both toplevel variants.
        ocaml-sources =
          let
            site = mkOcamlEngine pkgs { sources.greeting = root + "/fixtures/greeting"; };
          in
          config.npmTask {
            name = "ocaml-sources";
            full = true;
            files = behaviourFiles;
            script = "node languages/ocaml/sources.check.ts ${site}";
            # For the binary cache (modules/dev/cache.nix), as those of ocaml-engines.
            passthru.sites = [ site ];
          };

        # Two engines on one site (D62): an id, a name, aliases and libraries each.
        ocaml-engines =
          let
            strings = mkOcamlEngine pkgs {
              id = "ocaml-strings";
              name = "OCaml with Astring";
              aliases = [ "ml-strings" ];
              libraries = [ pkgs.ocamlPackages.astring ];
            };
            regex = mkOcamlEngine pkgs {
              id = "ocaml-regex";
              name = "OCaml with Re";
              aliases = [ "ml-regex" ];
              libraries = [ pkgs.ocamlPackages.re ];
            };
          in
          config.npmTask {
            name = "ocaml-engines";
            full = true;
            files = behaviourFiles;
            script = "node languages/ocaml/engines.check.ts ${strings} ${regex}";
            passthru.sites = [
              strings
              regex
            ];
          };
      };
    };
}
