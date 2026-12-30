# The licence texts of the libraries and fonts Pyodide's build puts into a wheel and the wheel
# does not carry itself (docs/plan.md L28): each is a file `licenses/<name>.txt` of a Python
# package whose `packages' bundle it, with the SPDX ids it stands for. Called by
# modules/languages/_python/package.nix with `{ pkgs }'.
#
# Versions are the ones the wheels of Pyodide 314.0.8 report (`PIL.features',
# `matplotlib.ft2font.__freetype_version__', `matplotlib._qhull.version()'): FreeType 2.13.3
# and libjpeg 9f (Emscripten's ports), LibTIFF 4.4.0, zlib 1.3.1, libwebp 1.2.2, Qhull 2020.2
# (8.0.2, matplotlib's own subproject) and matplotlib 3.10.8's vendored Agg 2.4 and BaKoMa
# fonts. Knuth-CTAN (the Computer Modern metrics, `afm/c*.afm'), APAFML (Adobe's metrics,
# `afm/p*.afm' and `pdfcorefonts/') and OFL-1.1 (Humor Sans, which Pyodide's recipe adds) are
# SPDX's texts.
{ pkgs }:
let
  spdx = id: "${pkgs.spdx-license-list-data.text}/text/${id}.txt";
  raw =
    url: hash:
    pkgs.fetchurl {
      inherit url hash;
    };
  # One file of a release tarball.
  member =
    name: tarball: path:
    pkgs.runCommand name { } ''
      tar -xOf ${tarball} ${path} > $out
    '';
  matplotlib = "https://raw.githubusercontent.com/matplotlib/matplotlib/v3.10.8";
in
{
  freetype = {
    ids = [ "FTL" ];
    text = raw "https://raw.githubusercontent.com/freetype/freetype/VER-2-13-3/docs/FTL.TXT" "sha256-CME1dV3ViQOUcPH9u0ANqquqpQ0LNm0Zzr/00imGuqE=";
  };
  libtiff = {
    ids = [ "libtiff" ];
    text =
      member "libtiff-COPYRIGHT"
        (raw "https://download.osgeo.org/libtiff/tiff-4.4.0.tar.gz" "sha256-kXIjs3U4lZrKO3kNLXOqbmJraI4C3NonKuwkwvSYq+0=")
        "tiff-4.4.0/COPYRIGHT";
  };
  # The README's "LEGAL ISSUES" are the licence.
  libjpeg = {
    ids = [ "IJG" ];
    text =
      member "libjpeg-README"
        (raw "https://storage.googleapis.com/webassembly/emscripten-ports/jpegsrc.v9f.tar.gz" "sha256-BHBcEQyyRpyqeftx+6PXv4NJFHBulkGkWJSFwfgyVls=")
        "jpeg-9f/README";
  };
  zlib = {
    ids = [ "Zlib" ];
    text = raw "https://raw.githubusercontent.com/madler/zlib/v1.3.1/LICENSE" "sha256-hF78d4V9SF2R+z4LiEqqkpNoxxeugYa2b+HtJJV1MkM=";
  };
  libwebp = {
    ids = [ "BSD-3-Clause" ];
    text = raw "https://raw.githubusercontent.com/webmproject/libwebp/v1.2.2/COPYING" "sha256-WuyGj2aeOEoiNypOihps19RMZM1FH5YMppzBcNHhOs8=";
  };
  qhull = {
    ids = [ "Qhull" ];
    text = raw "https://raw.githubusercontent.com/qhull/qhull/v8.0.2/COPYING.txt" "sha256-EG1VyTH9aoSCLlNF2QAnPQWfHCcxDQJWfMsxPF0YxV0=";
  };
  # Agg's notice heads each of its sources; no SPDX id names it.
  agg = {
    ids = [ "LicenseRef-Agg" ];
    text = pkgs.runCommand "agg-notice" { } ''
      head -n 10 ${raw "${matplotlib}/extern/agg24-svn/include/agg_basics.h" "sha256-9xFkfCuMqnjKxdCZO1nu2X9mHCNpyz5P4bytKl5XUmY="} > $out
    '';
  };
  bakoma = {
    ids = [ "LicenseRef-BaKoMa" ];
    text = raw "${matplotlib}/LICENSE/LICENSE_BAKOMA" "sha256-k62ytTwCt84Gsmv/QTWMISSPQv7Sh7Yz7EwxA4N3zbs=";
  };
  knuth-ctan = {
    ids = [ "Knuth-CTAN" ];
    text = spdx "Knuth-CTAN";
  };
  apafml = {
    ids = [ "APAFML" ];
    text = spdx "APAFML";
  };
  humor-sans = {
    ids = [ "OFL-1.1" ];
    text = pkgs.runCommand "humor-sans-notice" { } ''
      {
        echo "Humor Sans 1.0 (mpl-data/fonts/ttf/Humor-Sans.ttf), copyright 2009 Michael Ciuffo,"
        echo "Reserved Font Name \"Humor-Sans\", is licensed under the SIL Open Font License 1.1:"
        echo
        cat ${spdx "OFL-1.1"}
      } > $out
    '';
  };
}
