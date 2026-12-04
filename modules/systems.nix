# The platforms every per-system output (dev shell, formatter, checks) is
# instantiated for: where the repo is worked on, not
# `lib.systems.flakeExposed'. x86_64-darwin is left out because nixpkgs 26.11
# dropped it; evaluating for it is an error, and listing it breaks
# `nix flake check --all-systems'.
{
  systems = [
    "x86_64-linux"
    "aarch64-linux"
    "aarch64-darwin"
  ];
}
