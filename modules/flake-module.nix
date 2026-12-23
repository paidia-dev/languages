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
#   engines.<id> pkgs { id ? ; name ? ; aliases ? ; libraries ? ; sources ? ; … }
#       How a language's package is made with arguments (modules/languages/
#       <id>.nix, partitioned). `playgroundEngines' is its old name, and
#       `lib.mk<Lang>Engine' the old functions: both stay for one release,
#       as they did in the framework before the split (its D72).
#   lib.mk<Lang>Engine
#       The old names of `engines.<id>'.
#
# Two module arguments every module of the partition may name: `cp', the
# framework's `lib' (paidia.lib) with two changes, and `packageIds', the ids
# of every package this flake builds (`packages.<id>'), which
# `packages.playgrounds', the site and the browser tests hold. The changes,
# both to `cp.mkLanguage':
# - It is given `nodeModules' (`packages.node-modules-workers'),
#   so that `assemble' compiles each grammar (the framework's D121). That
#   node_modules holds Shiki's three packages beside `@paidia/protocol' and
#   `/worker' (package.json), not the framework's UI: a change to the UI
#   leaves every package, and its binary-cache entry, as it was (docs/plan.md L9).
# - It adds the titles of the package in other languages (./languages/_titles.nix, L70).
{
  inputs,
  lib,
  ...
}:
let
  self = inputs.self;
  titles = import ./languages/_titles.nix { inherit lib; };

  # The old `lib.mk<Lang>Engine' names, which now call the engines.
  oldEngineNames = {
    mkOcamlEngine = "ocaml";
    mkOxcamlEngine = "oxcaml";
    mkKokaEngine = "koka";
    mkEffektEngine = "effekt";
    mkAgdaEngine = "agda";
    mkHaskellEngine = "haskell";
    mkGleamEngine = "gleam";
    mkRustEngine = "rust";
    mkTypstEngine = "typst";
    mkLogicEngine = "logic";
    mkLinearLogicEngine = "linear-logic";
    mkModalLogicEngine = "modal-logic";
    mkLambdaEngine = "lambda";
    mkCalculusEngine = "calculus";
  };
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
          pkgs: args:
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
        "shell"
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
        "arm64"
        "gleam"
        "scala"
        "erlang"
        "elixir"
        "dart"
        "sql"
        "smtlib"
        "clingo"
        "minizinc"
        "csharp"
        "fsharp"
        "sml"
        "bqn"
        "uiua"
        "typst"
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
      lib = lib.mapAttrs (
        _: id: pkgs: args:
        self.engines.${id} pkgs args
      ) oldEngineNames;

      # The framework's module, with these languages as its engines.
      flakeModules.default = {
        key = "languages/flakeModules.default";
        imports = [ inputs.paidia.flakeModules.default ];
        perSystem = {
          paidia.engines = self.engines;
        };
      };

      # The old name of `engines'.
      playgroundEngines = self.engines;
    };
  };
}
