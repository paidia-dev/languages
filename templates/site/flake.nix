# SPDX-License-Identifier: 0BSD
#
#   nix build          the finished site, in result/
#   nix run            the same site, served on this machine
#   nix flake check    the site, checked as its host serves it
{
  description = "A website with code that its readers can run";

  # The binary cache with the finished languages.
  nixConfig = {
    extra-substituters = [ "https://paidia.cachix.org" ];
    extra-trusted-public-keys = [ "paidia.cachix.org-1:8nN9nLJeh2GZU7xmBZT16aSqcBaI2wGMNZHVew72TIM=" ];
  };

  inputs = {
    languages.url = "github:paidia-dev/languages";
    paidia.follows = "languages/paidia";
    nixpkgs.follows = "languages/nixpkgs";
    flake-parts.follows = "languages/flake-parts";
  };

  outputs =
    inputs:
    inputs.flake-parts.lib.mkFlake { inherit inputs; } {
      imports = [ inputs.languages.flakeModules.default ];

      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "aarch64-darwin"
      ];

      perSystem =
        {
          config,
          inputs',
          lib,
          pkgs,
          ...
        }:
        let
          # The languages and the sandbox, made from the options of `paidia' below.
          inherit (config.packages) playgrounds;

          # The pages, with the output of each playground marked `precompute' written into them. All
          # playgrounds run here, and one that fails stops the build.
          pages = inputs.paidia.lib.mkPages pkgs {
            site = ./pages;
            inherit playgrounds;
          };
        in
        {
          paidia = {
            languages = {
              lua.enable = true;
              python.enable = true;
            };
            # Where the site has the playgrounds.
            base = "/paidia/";
            # Where you publish: cloudflare, netlify, nginx, caddy, apache, or none for a host that
            # sends no headers, such as GitHub Pages.
            host = "cloudflare";
            site = config.packages.default;
          };

          packages.default = pkgs.runCommand "site" { } ''
            cp -r --no-preserve=mode ${pages} $out
            cp -r --no-preserve=mode ${playgrounds} $out/paidia
            # The headers of the sandbox, where Cloudflare and Netlify look for them. For Apache, copy
            # headers/htaccess to $out/paidia/.htaccess in their place.
            cp $out/paidia/headers/_headers $out
          '';

          apps.default = {
            meta.description = "Serves the site on this machine";
            program = pkgs.writeShellScriptBin "serve" ''
              exec ${lib.getExe inputs'.paidia.packages.paidia} test-server ${config.packages.default} --mode site "$@"
            '';
          };
        };
    };
}
