# The data in the crates of Typst, which has licences of its own: the citation styles in hayagriva, the
# hyphenation patterns in hypher and the syntax definitions in two-face. For the packages whose engine holds
# those crates (typst.nix, python-manim.nix):
#
#   import ./_typst/data.nix { inherit pkgs; } { holder; hypher; two-face; }  ->  {
#     ids           the licences of the data
#     hypherSource  hypher's repository: `patterns/' with their notices, and `tries/', what the crate compiles in
#     leftOut       the patterns that no package may hold, by hypher's feature and their file there. Slovak's
#                   are under the GPL-2.0-or-later, which hypher's own licence does not say
#     notice        a file: each notice, with the texts
#     parts         what of it asks for its source, for _source.nix
#   }
#
# `holder' is the file that holds the data, and the others are the versions of the crates and their hashes.
{ pkgs }:
{
  holder,
  hypher,
  two-face,
  hayagriva,
}:
let
  inherit (pkgs) lib;
  leftOut.slovak = "hyph-sk.tex";
  hypherSource = pkgs.fetchzip {
    url = "https://github.com/typst/hypher/archive/refs/tags/v${hypher.version}.tar.gz";
    inherit (hypher) hash;
  };
  acknowledgements = pkgs.fetchurl {
    url = "https://raw.githubusercontent.com/CosmicHorrorDev/two-face/v${two-face.version}/generated/acknowledgements_full.md";
    inherit (two-face) hash;
  };
  patterns = "https://github.com/typst/hypher/tree/v${hypher.version}/patterns";
in
{
  inherit hypherSource leftOut;
  ids = [
    "CC-BY-SA-3.0"
    "LPPL-1.3c"
    "FSFAP"
    "hyphen-bulgarian"
    "LicenseRef-Yves-Codet"
    "WTFPL"
    "LGPL-2.1-only"
  ];
  notice = pkgs.runCommand "typst-data.NOTICE.txt" { nativeBuildInputs = [ pkgs.python3 ]; } ''
    python3 -I ${./data.py} ${lib.escapeShellArg holder} ${hypherSource}/patterns ${acknowledgements} \
      ${pkgs.spdx-license-list-data.text}/text $out ${lib.escapeShellArgs (lib.attrValues leftOut)}
  '';
  parts = [
    {
      name = "Hungarian's hyphenation patterns, in hypher ${hypher.version}";
      licence = "LGPL-2.1-only";
      url = patterns;
    }
    {
      name = "Hyphenation patterns of other languages, in hypher ${hypher.version}, as the notice says";
      licence = "LPPL-1.3c";
      url = patterns;
    }
    {
      name = "Citation styles and locales, in hayagriva ${hayagriva}";
      licence = "CC-BY-SA-3.0";
      url = [
        "https://github.com/citation-style-language/styles"
        "https://github.com/citation-style-language/locales"
      ];
    }
  ];
}
