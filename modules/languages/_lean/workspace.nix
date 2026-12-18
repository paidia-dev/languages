# The Lake workspace the Lean package's server runs in (a helper of modules/languages/lean.nix):
#
#   import ./_lean/workspace.nix { inherit pkgs toolchain; }  ->  a directory
#
# `lake serve` runs Lean's server for the files of a workspace and for files beside it, with the
# search path of every package the workspace requires: how Lean's editors (vscode-lean4,
# lean4web) start it. This one requires nothing: Lean's own Init, Std and Lean are the
# toolchain's. Lake writes `lake-manifest.json` here, at build time; a jail mounts the
# directory read-only, and the reader's documents live beside it, never in it.
{ pkgs, toolchain }:
pkgs.runCommand "lean-workspace-${toolchain.version}"
  {
    nativeBuildInputs = [ toolchain ];
  }
  ''
    mkdir -p $out
    cd $out
    printf 'name = "playground"\n' > lakefile.toml
    HOME=$TMPDIR lake env true
    test -f lake-manifest.json
  ''
