# languages: the ready-made language packages of code-playgrounds (OCaml,
# OxCaml, Koka, Effekt, Haskell, JavaScript, TypeScript, Python, Lua, Prolog,
# Scheme, Rocq, Agda, Rust, Gleam, SQL, Standard ML, Typst and the logics of
# deduxit), each a package the framework's sandboxed frame runs, and the site
# that shows them. The framework is the input `code-playgrounds'
# (https://github.com/playgroundkit/code-playgrounds); docs/plan.md here
# points to its decisions.
#
# A flake in the dendritic pattern (flake-parts): every .nix file under
# modules/ is a flake-parts module and implements one concern (a path segment
# starting with `_' is skipped: helpers a module imports by hand).
#
# Two parts, as the framework's (its D70). The modules directly in modules/
# need only nixpkgs and flake-parts: `lib' (the old `mk<Lang>Engine' names,
# `ocamlCheck') and `flakeModules.default'. A site that builds one language
# therefore locks three inputs: nixpkgs, flake-parts and the framework. The
# rest is the partition `full': modules/languages (each language's package
# and engine) and modules/dev (dev shell, formatter, checks, the site), with
# the inputs of nix/inputs/flake.nix and that directory's own lock.
# `packages', `checks', `devShells', `apps', `formatter' and `engines' come
# from it.
{
  description = "Ready-made language packages for code-playgrounds: OCaml, OxCaml, Koka, Effekt, Haskell, Python, Rust and more, in the browser";

  inputs = {
    # The project-hosted channel tarball, not `github:nixos/nixpkgs/...': the
    # same Hydra-tested revision, off GitHub's rate limits, still locked to a
    # revision (the Lockable HTTP Tarball Protocol).
    nixpkgs.url = "https://channels.nixos.org/nixpkgs-unstable/nixexprs.tar.zst";

    flake-parts = {
      url = "github:hercules-ci/flake-parts";
      inputs.nixpkgs-lib.follows = "nixpkgs";
    };

    # The framework: the library that builds a package and a site, the flake
    # module, the conformance kit, the npm package.
    code-playgrounds = {
      url = "github:playgroundkit/code-playgrounds";
      inputs = {
        nixpkgs.follows = "nixpkgs";
        flake-parts.follows = "flake-parts";
      };
    };
  };

  outputs =
    inputs:
    let
      inherit (inputs.nixpkgs) lib;
      # The modules of a directory: its .nix files at any depth, none below a
      # path segment that starts with `_'.
      modulesIn =
        dir:
        lib.filter (
          path:
          lib.hasSuffix ".nix" path && !lib.hasInfix "/_" (lib.removePrefix (toString dir) (toString path))
        ) (lib.filesystem.listFilesRecursive dir);
      # The files directly in modules/; a directory there belongs to the partition.
      rootModules = lib.mapAttrsToList (name: _: ./modules + "/${name}") (
        lib.filterAttrs (name: type: type == "regular" && lib.hasSuffix ".nix" name) (
          builtins.readDir ./modules
        )
      );
    in
    inputs.flake-parts.lib.mkFlake { inherit inputs; } {
      imports = [ inputs.flake-parts.flakeModules.partitions ] ++ rootModules;

      partitions.full = {
        extraInputsFlake = ./nix/inputs;
        module.imports = modulesIn ./modules/languages ++ modulesIn ./modules/dev;
      };

      partitionedAttrs = lib.genAttrs [
        "packages"
        "checks"
        "devShells"
        "apps"
        "formatter"
        "engines"
      ] (_: "full");
    };
}
