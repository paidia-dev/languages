# The notice of GMP 6, `import ./_gmp.nix { inherit pkgs; }': a line that names it, and its licence.
{ pkgs }:
pkgs.runCommand "gmp-notice" { } ''
  {
    printf 'GMP, https://gmplib.org, Copyright Free Software Foundation, Inc.\n\n'
    cat ${pkgs.spdx-license-list-data.text}/text/LGPL-3.0-or-later.txt
  } > $out
''
