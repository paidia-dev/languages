# The template for `nix flake init' (docs/plan.md L96): a website with playgrounds, a flake of its own that
# builds wherever it is put. This repository builds it from the same files (modules/dev/site-template.nix).
#
#   nix flake init -t github:paidia-dev/languages
{
  flake.templates = rec {
    site = {
      path = ../templates/site;
      description = "A website with playgrounds in the ready-made languages";
      welcomeText = "`nix run` builds the site and serves it on this machine. `README.md` says how to go on.";
    };
    default = site;
  };
}
