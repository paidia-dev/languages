# What a site that uses these languages imports, and the names it may call
# (a root module: it needs nixpkgs and flake-parts only; the languages'
# engines are read from the partition, `engines', when a site enables one).
#
#   flakeModules.default
#       The framework's flake module (`paidia.languages.<name>', the
#       `paidia' options) with this flake's `engines' set as
#       `paidia.engines', so that
#         paidia.languages.ocaml = { };
#         paidia.languages.ocaml-optics = { engine = "ocaml"; libraries = [ … ]; };
#         paidia.languages.lua = { libraries = [ "inspect" ]; sources.mine = ./mine; };
#       build the languages in this repository. A site that took its engines
#       from the framework's own flake module imports this one instead.
#       A language without arguments of its own is `packages.x86_64-linux.<id>' on every
#       machine, with this flake's own nixpkgs, whatever the site's is: a package holds
#       the same files everywhere, and the binary cache has them of that system alone (L97).
#   engines.<id> pkgs { id ? ; name ? ; aliases ? ; libraries ? ; sources ? ; … }
#       How a language's package is made with arguments (modules/languages/
#       <id>.nix, partitioned).
#
# Two module arguments every module of the partition may name: `cp', the
# framework's `lib' (paidia.lib) with three changes, and `packageIds', the ids
# of every package this flake builds (`packages.<id>'), which
# `packages.playgrounds', the site and the browser tests hold. The changes,
# both to `cp.mkLanguage':
# - It is given `nodeModules' (`packages.node-modules-workers'),
#   so that `assemble' compiles each grammar (the framework's D121). That
#   node_modules holds Shiki's three packages beside `@paidia/protocol' and
#   `/worker' (package.json), not the framework's UI: a change to the UI
#   leaves every package, and its binary-cache entry, as it was (docs/plan.md L9).
# - It adds the titles of the package in other languages (./languages/_titles.nix, L70).
# - The description of a package without `readsFiles' says that a playground is one file (L91).
{
  inputs,
  lib,
  packageIds,
  ...
}:
let
  self = inputs.self;
  titles = import ./languages/_titles.nix { inherit lib; };

  # The engine of a site: the finished package, unless the site gives an argument that the build takes.
  # `lean' and `rocq-server' are not in the cache, so they are built as ever. So is `oxcaml' on another
  # system: evaluating its package runs opam's solver, which a machine of that system cannot (opam-nix).
  siteEngine =
    id: engine: pkgs: args:
    let
      identity = lib.intersectAttrs (lib.genAttrs [ "id" "name" "aliases" ] (_: null)) args;
      finished = self.packages.x86_64-linux.${id};
      # OCaml's engine keeps this alias under another name too.
      kept = lib.optionalAttrs (id == "ocaml") { aliases = [ "ml" ]; };
    in
    if
      !lib.elem id packageIds
      || (id == "oxcaml" && pkgs.stdenv.hostPlatform.system != "x86_64-linux")
      || removeAttrs args (lib.attrNames identity) != { }
    then
      engine pkgs args
    else if identity == { } then
      finished
    else
      inputs.paidia.lib.renamePackage pkgs finished ({ inherit id; } // kept // identity);
in
{
  imports = [ inputs.flake-parts.flakeModules.flakeModules ];

  options.flake = {
    lib = lib.mkOption {
      type = lib.types.lazyAttrsOf lib.types.raw;
      default = { };
      description = "Functions this flake offers to others, as its `lib' output.";
    };
    engines = lib.mkOption {
      type = lib.types.lazyAttrsOf lib.types.raw;
      default = { };
      description = "Per language id, `pkgs: args: package`: its package built with arguments. Partitioned (flake.nix).";
    };
  };

  config = {
    _module.args = {
      cp = inputs.paidia.lib // {
        mkLanguage =
          pkgs: given:
          let
            args = given // {
              source = given.source // {
                description =
                  given.source.description
                  + lib.optionalString (!(given.source.readsFiles or false)) " A playground is one file.";
              };
            };
          in
          inputs.paidia.lib.mkLanguage pkgs (
            {
              nodeModules = self.packages.${pkgs.stdenv.hostPlatform.system}.node-modules-workers;
            }
            // args
            // titles.translated args
          );
      };
      packageIds = [
        "ocaml"
        "oxcaml"
        "koka"
        "effekt"
        "haskell"
        "java"
        "javascript"
        "typescript"
        "html"
        "css"
        "python"
        "python-manim"
        "lua"
        "ruby"
        "php"
        "r"
        "prolog"
        "egglog"
        "scheme"
        "common-lisp"
        "clojurescript"
        "logo"
        "chess"
        "ink"
        "english"
        "cedar"
        "sparql"
        "openqasm"
        "qsharp"
        "latex-math"
        "smiles"
        "shell"
        "github-actions"
        "messageformat"
        "rocq"
        "agda"
        "c"
        "cpp"
        "rzk"
        "twelf"
        "abella"
        "elpi"
        "idris2"
        "llvm-ir"
        "rust"
        "go"
        "go-game"
        "glsl"
        "arm64"
        "gleam"
        "scala"
        "erlang"
        "elixir"
        "dart"
        "dot"
        "d2"
        "dbml"
        "sql"
        "catala"
        "beancount"
        "smtlib"
        "clingo"
        "minizinc"
        "csharp"
        "fsharp"
        "sml"
        "bqn"
        "uiua"
        "typst"
        "alphatex"
        "wat"
        "riscv"
        "mips"
        "nix"
        "jq"
        "forth"
        "fortran"
        "zig"
        "x86-64"
        "x86-64-gas"
        "logic"
        "linear-logic"
        "modal-logic"
        "lambda"
        "calculus"
      ];
    };

    flake = {
      # The framework's module, with these languages as its engines.
      flakeModules.default = {
        key = "languages/flakeModules.default";
        imports = [ inputs.paidia.flakeModules.default ];
        perSystem = {
          paidia.engines = lib.mapAttrs siteEngine self.engines;
        };
      };
    };
  };
}
