# The Catala language package (languages/catala, docs/plan.md L113): the text of a law with its program under
# each article, one file that is both.
#
#   packages.catala             the package directory: manifest.json, the two workers, Catala, the grammar,
#                               the examples, the licences
#   packages.catala-engine      Catala's interpreter and its language server, compiled to one script
#                               (_catala/engine.nix)
#   packages.catala-workers     lsp.js and run.js, bundled
#   checks.catala-conformance   the conformance kit: a diagnostic, hover, completion, every example
#   checks.catala-behaviour     definitions in the standard library, rename, the two places of an error, what
#                               a run says of each step (languages/catala/behaviour.check.ts)
#
# Two workers (the framework's docs/protocol.md §3), both on the one script, so that a page fetches it once:
#   lsp   catala-lsp, Catala's own language server
#   run   the interpreter, on the scopes marked `#[test]'
# Two, not one, because the compiler keeps its options and the errors it has met in global variables.
#
# JavaScript only: the script takes some 0.1 s for a law of a hundred lines, and a second build for
# WebAssembly would double what there is to check. The policy is `plain': nothing evaluates code.
#
# Pinned: Catala and catala-language-server, their releases by hash, Apache-2.0. The grammar is the package's
# own: the one of Catala's editor extension colours a word inside a name (`or' in `order'), and gives the law's
# text no colour of prose. Its `markup' scopes, of which the kit warns, are for that prose.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/catala;

  engine = pkgs: import ./_catala/engine.nix { inherit pkgs root; };

  tree = "application/vnd.playground.tree+json";
  diagnostics = "application/vnd.playground.diagnostics+json";
  output = id: title: {
    inherit id title;
    triggers = [
      "run"
      "change"
    ];
    kinds = [
      tree
      "text/plain"
      diagnostics
    ];
  };

  worker = id: serves: {
    inherit id;
    serves = [ serves ];
    variants = [
      {
        runtime = "js";
        entry = "${id}.js";
        files = [
          "${id}.js"
          "catala_playground.bc.js"
        ];
        policy = "plain";
      }
    ];
  };

  example =
    {
      name,
      file,
      status ? null,
    }:
    {
      inherit name;
      path = "examples/${file}.catala_en";
      expected = {
        result = "examples/${file}.result";
        why = "examples/${file}.why";
      };
    }
    // lib.optionalAttrs (status != null) { inherit status; };

  mkPackage =
    pkgs:
    let
      inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) catala-engine catala-workers;
      inherit (engine pkgs) version licences;
    in
    cp.mkLanguage pkgs {
      id = "catala";
      src = pkgs.runCommand "playground-catala-files" { } ''
        mkdir -p $out/examples
        cp ${catala-workers}/{lsp,run}.js ${root}/catala.tmLanguage.json $out/
        cp -r ${catala-engine}/. ${licences}/. $out/
        cp ${root}/examples/* $out/examples/
      '';
      source = {
        name = "Catala";
        inherit version;
        description = "Catala ${version}, a language for laws: the text of a law, and under each article the program that says the same. Run the scopes marked #[test], and see what they give and which article each value comes from. Catala's own language server checks the law as you type. English keywords only, one file, and no formatter.";
        # Theirs is `.catala_en', and the framework takes none with an underscore.
        extensions = [ ];
        grammar = {
          scopeName = "source.catala";
          path = "catala.tmLanguage.json";
        };
        editor = {
          comments.line = "#";
          indentUnit = "  ";
          wordChars = "'";
          lineNumbers = false;
          # Half of a law is prose.
          wrap = true;
        };
        workers = [
          (worker "lsp" "lsp")
          (worker "run" "outputs")
        ];
        outputs = [
          (output "result" "Result")
          (output "why" "Why")
        ];
        examples = map example [
          {
            name = "What an airline owes for a late flight";
            file = "flight";
          }
          {
            name = "Leap years: exceptions to exceptions";
            file = "calendar";
          }
          {
            name = "Who may borrow a book";
            file = "library";
          }
          {
            name = "Dates and months";
            file = "leave";
          }
          {
            name = "The people of a household";
            file = "household";
          }
          {
            name = "Two articles that contradict";
            file = "conflict";
            status = "error";
          }
        ];
        # The package's own code; Catala, its server and ninja_utils (Apache-2.0); OCaml's runtime, the
        # backend's, menhirLib, ocamlgraph, camlp-streams, re and zarith (LGPL with the linking exception);
        # bindlib and ubase (LGPL-3.0); the other libraries (BSD, ISC and MIT).
        license = "(MIT OR Apache-2.0) AND Apache-2.0 AND LGPL-3.0-only AND LGPL-3.0-or-later AND LGPL-2.1-only WITH OCaml-LGPL-linking-exception AND LGPL-2.1-or-later WITH OCaml-LGPL-linking-exception AND LGPL-2.0-only WITH OCaml-LGPL-linking-exception AND BSD-3-Clause AND BSD-2-Clause AND ISC AND MIT";
      };
    };
in
{
  flake.engines.catala = cp.mkEngine "catala" (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      catala = mkPackage pkgs;
      sources = lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name) root;
    in
    {
      toolchains.catala.source = "https://github.com/CatalaLang/catala";

      packages = {
        inherit catala;
        catala-engine = (engine pkgs).web;

        catala-workers = config.npmTask {
          name = "catala-workers";
          files = [
            (lib.fileset.difference sources (root + "/behaviour.check.ts"))
            ../../languages/answers.ts
            ../../languages/library-text.ts
            ../../languages/ocaml-script.ts
            ../../languages/show.ts
          ];
          script = "node languages/catala/build.ts $TMPDIR/workers";
          installPhase = "cp -r $TMPDIR/workers $out";
        };
      };

      checks = {
        catala-conformance = cp.checkLanguage pkgs catala {
          invalid.text = "```catala\nscope\n```\n";
          diagnostic.text = "```catala\nscope\n```\n";
          hover = {
            text = "```catala\ndeclaration scope A:\n  output x content money\n\nscope A:\n  definition x equals $1.00\n```\n";
            line = 5;
            character = 13;
            contains = "money";
          };
          completion = {
            text = "```catala\ndeclaration scope A:\n  output fee content money\n\nscope A:\n  definition fee equals $1.00\n```\n";
            line = 5;
            character = 15;
            label = "fee";
          };
        };
        catala-behaviour = config.npmTask {
          name = "catala-behaviour";
          full = true;
          files = [ (root + "/behaviour.check.ts") ];
          script = "node languages/catala/behaviour.check.ts ${catala}";
        };
      };
    };
}
