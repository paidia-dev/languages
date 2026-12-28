# The template for a site (templates/site, docs/plan.md L96), built as a copy of it is: from its own flake,
# with this repository as its input `languages'. It is taken alone into the store first, so a path that
# leaves its directory fails the evaluation.
#
#   checks.site-template   the checks of its flake, which hold the site to what its host serves; the output
#                          of each playground that asks for it is in its page; and what `nix run' starts
#                          serves the page, and a sandbox frame with its policy
{ inputs, self, ... }:
{
  perSystem =
    {
      lib,
      pkgs,
      system,
      ...
    }:
    let
      template = builtins.path {
        path = ../../templates/site;
        name = "site-template";
      };
      flake = import (template + "/flake.nix");
      itsInputs = lib.mapAttrs (
        name: _: if name == "languages" then self else inputs.${name}
      ) flake.inputs;
      outputs = flake.outputs (
        itsInputs
        // {
          self = {
            outPath = template;
            inputs = itsInputs;
          };
        }
      );
      site = outputs.packages.${system}.default;
    in
    {
      checks.site-template =
        pkgs.runCommand "check-site-template"
          {
            nativeBuildInputs = [ pkgs.curl ];
            itsChecks = lib.attrValues outputs.checks.${system};
            __darwinAllowLocalNetworking = true;
          }
          ''
            page=${site}/index.html
            asked=$(grep -c '<paidia-playground [^>]*precompute' $page)
            computed=$(grep -c '<template data-outputs>' $page)
            [[ $asked -gt 0 && $computed == "$asked" ]] \
              || { echo "the page has the output of $computed of its $asked playgrounds" >&2; exit 1; }

            ${outputs.apps.${system}.default.program} --port 0 > log &
            server=$!
            for _ in $(seq 100); do grep -q http log && break; sleep 0.1; done
            url=$(grep -o 'http://[^ ]*' log)
            curl -fsS "$url/" | cmp - $page
            frame=$(cd ${site} && echo paidia/frame/wasm/*.html)
            curl -fsSI "$url/$frame" | grep -i "^content-security-policy: default-src 'none'"
            kill $server
            touch $out
          '';
    };
}
