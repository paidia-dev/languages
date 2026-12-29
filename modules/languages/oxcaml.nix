# The OxCaml language package (languages/oxcaml, the framework's docs/plan.md D25): Jane
# Street's branch of OCaml, with modes (`local_`, `@ portable`), unboxed types
# and the rest of its extensions. It is the OCaml package's sources
# (languages/ocaml), built by OxCaml's compiler and tools.
#
#   engines.oxcaml pkgs { id ? ; name ? ; aliases ? ; libraries ? { }; sources ? { }; }
#       The package directory built by `lib.mkLanguage', with the extra
#       libraries linked into the toplevel and visible to the language
#       server. `libraries' maps an opam package of OxCaml's or the official
#       opam repository to a version (`"*"': opam's choice); its findlib name
#       is the same. They are resolved with the toolchain (_oxcaml/toolchain.nix).
#       `sources' maps a dune library's name to its directory (a `dune' file
#       with `(library (name <name>))' and its modules), for a library with no
#       opam package: it is copied into the engine's dune project at
#       vendor/<name>, built by the same compiler, linked like the others, and
#       its interfaces exported to the toplevel and packed for Merlin. It may
#       use the standard library and `libraries'.
#   packages.oxcaml
#       That, with no extra library.
#   checks.oxcaml-sources
#       A package with a local dune library (fixtures/greeting): a program
#       that calls it runs, and Merlin knows its types (sources.check.ts).
#   checks.oxcaml-conformance
#       The conformance kit on it, in both toplevel variants: a diagnostic, a hover,
#       a completion, and every example against its `.expected' file.
#   checks.oxcaml-session
#       What the runs of one session share and what is kept from the others
#       (languages/ocaml/session.check.ts, L66).
#   checks.oxcaml-structure
#       A document runs as the structures of a compiled file (structure.check.ts);
#       a `[@zero_alloc]' gets a warning, as only the native compiler checks it.
#
# This is import-from-derivation: the package evaluates opam's solver
# (_oxcaml/toolchain.nix), and building it compiles OxCaml's compiler and
# tools from source (nothing comes from a cache), which takes a while the
# first time. It is evaluated only for OxCaml's own outputs, and for a
# consumer that enables the language (`paidia.languages.oxcaml').
#
# What is built, from languages/ocaml (a dune project) with the one file
# OxCaml replaces (languages/oxcaml/lsp/lsp_toolchain.ml):
#   - the toplevel twice, as the OCaml package does: wasm_of_ocaml 6.4.1+ox
#     (`--effects=cps') and js_of_ocaml 6.4.1+ox, whole-program, with QCheck,
#     Check, the compiler's own libraries `stdlib_stable' and
#     `stdlib_upstream_compatible' (functions on unboxed numbers) and the extra
#     libraries linked in, and the OCaml package's two patches. The worker's glue asks it to
#     run a document as the structures of a compiled file, as OxCaml infers
#     modes across a structure;
#   - the language server: Merlin 5.6.1-504+ox compiled by js_of_ocaml, with
#     the interfaces of the standard library, QCheck, Check and the extra
#     libraries in packs, `cmis/*.bin', which the OCaml package's loader
#     (lsp.js) puts into Merlin's file system. Hover adds the modes Merlin
#     infers;
#   - the workers' glue (the toplevel's JSON-RPC, the framework's packages/worker, and the
#     language server's loader), the OCaml package's, bundled by Vite
#     (`packages.oxcaml-glue').
# The compiler's store path is blanked out of the output
# (remove-references-to), so that a site that serves the package does not
# carry the compiler's closure.
{
  inputs,
  lib,
  self,
  cp,
  ...
}:
let
  tests = import ./_tests.nix;
  root = ../../languages/oxcaml;
  ocamlRoot = ../../languages/ocaml;

  toolchain =
    pkgs: libraries: import ./_oxcaml/toolchain.nix { inherit inputs pkgs; } { inherit libraries; };

  mkOxcamlEngine =
    pkgs:
    {
      libraries ? { },
      sources ? { },
    }:
    let
      scope = toolchain pkgs libraries;
      # The first two come with the compiler.
      names = [
        "stdlib_stable"
        "stdlib_upstream_compatible"
      ]
      ++ lib.attrNames libraries;
      local = import ./_ocaml/local-sources.nix { inherit lib pkgs; } sources;
      locals = local.names;

      # The OCaml package's dune project, and the file OxCaml replaces.
      dune = pkgs.runCommand "oxcaml-dune-sources" { } ''
        cp -r --no-preserve=mode ${
          lib.fileset.toSource {
            root = ocamlRoot;
            fileset = lib.fileset.unions [
              (ocamlRoot + "/dune-project")
              (ocamlRoot + "/libraries.txt")
              (ocamlRoot + "/session")
              (ocamlRoot + "/check")
              (ocamlRoot + "/program")
              (ocamlRoot + "/toplevel")
              (ocamlRoot + "/toplevel-wasm")
              (ocamlRoot + "/lsp")
            ];
          }
        } $out
        install -m644 ${root}/lsp/lsp_toolchain.ml $out/lsp/lsp_toolchain.ml
      '';

      engine = pkgs.stdenv.mkDerivation {
        pname = "playground-oxcaml-engine";
        version = "0.1.0";
        src = dune;
        strictDeps = true;
        nativeBuildInputs = with scope; [
          ocaml
          ocamlfind
          dune
          js_of_ocaml-compiler
          js_of_ocaml-toplevel # jsoo_listunits
          wasm_of_ocaml-compiler
          pkgs.binaryen # wasm_of_ocaml runs its tools
          pkgs.nodejs_26 # lsp/pack.ts
          pkgs.removeReferencesTo
        ];
        buildInputs =
          with scope;
          [
            js_of_ocaml
            js_of_ocaml-toplevel
            wasm_of_ocaml-compiler
            qcheck-core
            merlin-lib
          ]
          ++ map (name: scope.${name}) (lib.attrNames libraries);
        postPatch = ''
          install -m644 ${
            pkgs.writeText "libraries.txt" (lib.concatMapStrings (n: "${n}\n") names)
          } libraries.txt
          substituteInPlace toplevel/dune toplevel-wasm/dune \
            --replace-fail '; @libraries@' ${lib.escapeShellArg (lib.concatStringsSep " " (names ++ locals))}
          ${local.postPatch}
          substituteInPlace lsp/lsp_toolchain.ml \
            --replace-fail '@merlin_version@' ${scope.merlin-lib.version}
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
          find $out -type f -exec remove-references-to -t ${scope.ocaml-variants} -t ${scope.oxcaml-compiler} {} +
          runHook postInstall
        '';
      };

      source = {
        id = "oxcaml";
        name = "OxCaml";
        version = scope.oxcaml-compiler.version;
        description = "OxCaml in the page: a toplevel with modes, unboxed types, effect handlers and files in memory, and Merlin's types, modes, errors and completion. An int has 31 bits (32 in a browser without WebAssembly's garbage collector), so use Int64 for larger numbers; [@zero_alloc] is not checked.";
        aliases = [ "ox" ];
        extensions = [ ".ml" ];
        grammar = {
          scopeName = "source.oxcaml";
          path = "oxcaml.tmLanguage.json";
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
        outputs = lib.importJSON (ocamlRoot + "/outputs.json") ++ [ (tests.output 20000) ];
        examples = [
          {
            name = "A key that is lent, not given";
            path = "examples/local.ml";
            expected = "examples/local.expected";
          }
          {
            name = "A ticket for one ride";
            path = "examples/once.ml";
            expected = "examples/once.expected";
          }
          {
            name = "Why a piano is a little out of tune";
            path = "examples/unboxed.ml";
            expected = "examples/unboxed.expected";
          }
          {
            name = "Modes from a later use";
            path = "examples/later-use.ml";
            expected = "examples/later-use.expected";
          }
          {
            name = "The pace of a run, from the input";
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
            name = "A stolen key, a mode error";
            path = "examples/mode-error.ml";
            expected = "examples/mode-error.expected";
            status = "error";
          }
        ];
        # As OCaml's (ocaml.nix).
        license = "(MIT OR Apache-2.0) AND LGPL-2.1-only WITH OCaml-LGPL-linking-exception AND LGPL-2.0-only WITH OCaml-LGPL-linking-exception AND MIT AND BSD-2-Clause AND BSD-3-Clause AND Apache-2.0";
      };

      licences = import ./_ocaml-licences.nix {
        inherit pkgs scope;
        id = "oxcaml";
        module = "modules/languages/oxcaml.nix";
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
        changes = import ./_ocaml/patches.nix ++ [ ./_oxcaml/wasm_of_ocaml-open-lib.patch ];
        compiler = "oxcaml-compiler";
        # These come in the compiler's repository.
        directories = {
          merlin-lib = "external/merlin";
          js_of_ocaml-compiler = "external/js_of_ocaml";
        };
      };

      src = pkgs.runCommand "playground-oxcaml-files" { } ''
        mkdir $out
        cp -r ${engine}/. $out/
        cp ${self.packages.${pkgs.stdenv.hostPlatform.system}.oxcaml-glue}/{toplevel,lsp}.js $out/
        cp ${root}/oxcaml.tmLanguage.json $out/
        cp ${(import ./_grammar-notice.nix { inherit pkgs; } [ "ocaml" ])} $out/LICENSE.grammar
        cp ${licences}/* $out/
        cp -r ${root}/examples $out/
      '';
    in
    cp.mkLanguage pkgs {
      id = "oxcaml";
      inherit src source;
    };
in
{
  # What flakeModules.default calls for `paidia.languages.oxcaml' (modules/playgrounds.nix).
  flake.engines.oxcaml = cp.mkEngine "oxcaml" mkOxcamlEngine;

  perSystem =
    {
      config,
      pkgs,
      ...
    }:
    let
      oxcaml = mkOxcamlEngine pkgs { };
      # sources.check.ts, structure.check.ts, OCaml's session.check.ts and what
      # they import (the harness is OCaml's); they run as npm tasks.
      checkFiles = [
        (root + "/sources.check.ts")
        (root + "/structure.check.ts")
        (ocamlRoot + "/harness.ts")
        (ocamlRoot + "/session.check.ts")
        ../../languages/sessions.ts
      ];
    in
    {
      # OxCaml is released as this repository of packages.
      toolchains.oxcaml = {
        source = "https://github.com/oxcaml/opam-repository";
        version = inputs.oxcaml-opam-repository.rev;
        branch = "main";
      };

      packages = {
        inherit oxcaml;
        oxcaml-glue = config.npmTask {
          name = "oxcaml-glue";
          files = [
            (ocamlRoot + "/build.ts")
            (ocamlRoot + "/glue.ts")
            (ocamlRoot + "/files.ts")
            ../../languages/ended.ts
            (ocamlRoot + "/lsp.ts")
            (ocamlRoot + "/lsp/pack.ts")
            (ocamlRoot + "/run.ts")
            (root + "/toplevel.ts")
          ];
          script = "node languages/ocaml/build.ts $TMPDIR/glue languages/oxcaml/toplevel.ts";
          installPhase = "cp -r $TMPDIR/glue $out";
        };
      };

      checks = {
        oxcaml-conformance = cp.checkLanguage pkgs oxcaml {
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

        # A document runs as the structures of a compiled file: modes that
        # follow from a later use, directives, a final expression, errors.
        oxcaml-session = config.npmTask {
          name = "oxcaml-session";
          full = true;
          files = checkFiles;
          script = "node languages/ocaml/session.check.ts ${oxcaml}";
        };

        oxcaml-structure = config.npmTask {
          name = "oxcaml-structure";
          full = true;
          files = checkFiles;
          script = "node languages/oxcaml/structure.check.ts ${oxcaml}";
        };

        # A local dune library (`sources'): a program that uses it runs, and
        # Merlin knows it, in both toplevel variants.
        oxcaml-sources = config.npmTask {
          name = "oxcaml-sources";
          full = true;
          files = checkFiles ++ [ (root + "/fixtures") ];
          script = "node languages/oxcaml/sources.check.ts ${
            mkOxcamlEngine pkgs { sources.greeting = root + "/fixtures/greeting"; }
          }";
        };
      };
    };
}
