# The notices of what Pyodide's core release links beside CPython, as a directory of files: CPython's own
# list of what it took from others (Expat, libffi, zlib, libmpdec, mimalloc, David M. Gay's conversion of
# numbers, the Mersenne Twister and more), and what that list leaves out. The versions are those of
# Pyodide's cpython/Makefile at the release; Pyodide ships none of these texts.
{ pkgs, pythonVersion }:
let
  raw = path: hash: {
    url = "https://raw.githubusercontent.com/${path}";
    inherit hash;
  };
  texts = pkgs.lib.mapAttrs (_: pkgs.fetchurl) {
    "cpython-parts.LICENSE.rst" =
      raw "python/cpython/v${pythonVersion}/Doc/license.rst" "sha256-xpXVULE15T44gH52SW0dsX0ixA5GHR8/NUyGGI0zBd0=";
    # The list has Expat's first authors, and not those since.
    "expat.LICENSE" =
      raw "python/cpython/v${pythonVersion}/Modules/expat/COPYING" "sha256-Ei8sJwAEcqIB0ze5sx9+srUtCRsChXBhqIgDcWEtlTQ=";
    "zstd.LICENSE" =
      raw "python/cpython-source-deps/zstd-1.5.7/LICENSE" "sha256-cFUmZJdjPJAlt3fHjrcjWvE5IhF0gO1cZ0Z3rcOBydg=";
    # In the public domain, as SQLite is; xz has the 0BSD since 5.6 only.
    "liblzma.LICENSE" =
      raw "xz-mirror/xz/v5.2.2/COPYING" "sha256-xPjhT6/kWNhICKTNi2n5RnPr4r+PyZIpFimmmsEiGPg=";
    "sqlite.LICENSE.md" =
      raw "sqlite/sqlite/version-3.39.0/LICENSE.md" "sha256-nGR5Ej8yoe1Q2aCvID3+iXLmUDWwze70NrX40JJFF/4=";
    "bzip2.LICENSE" =
      raw "emscripten-ports/bzip2/1.0.6/LICENSE" "sha256-SRnPsUpzzWT872exB2E5cM8WWaCapnXboxMU83O8cgQ=";
    "stackframe.LICENSE" =
      raw "pyodide/pyodide/314.0.8/src/js/vendor/stackframe/LICENSE" "sha256-iZ2p2ZHLIRo2QrhOgqmuC0tORFRv0gfjTX1OwutA9CA=";
  };
  # HACL*, the cryptography of `hashlib': its notice opens each of its files.
  hacl = pkgs.fetchurl (
    raw "python/cpython/v${pythonVersion}/Modules/_hacl/Hacl_Hash_SHA2.c" "sha256-+K84LefimnPHJvnHB3BJjd2Z4sRwJIntbmNPC2hZfJU="
  );
  emscripten = "${pkgs.emscripten}/share/emscripten";
in
pkgs.runCommand "python-interpreter-licences" { } ''
  mkdir $out
  ${pkgs.lib.concatStrings (pkgs.lib.mapAttrsToList (name: text: "cp ${text} $out/${name}\n") texts)}
  { printf 'HACL*, in CPython:\n\n'; sed '/\*\//q' ${hacl} | sed 's|^ *[/*]*\*/\? \?||'; } > $out/hacl.LICENSE
  grep -q 'HACL\* Contributors' $out/hacl.LICENSE
  cp ${(import ../_musl.nix { inherit pkgs; }).emscripten} $out/musl.LICENSE
  cp ${import ../_mini-lz4.nix { inherit pkgs; }} $out/mini-lz4.LICENSE
  cp ${emscripten}/LICENSE $out/emscripten.LICENSE
  cp ${emscripten}/system/lib/compiler-rt/LICENSE.TXT $out/compiler-rt.LICENSE
''
