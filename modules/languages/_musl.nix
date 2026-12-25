# The notices of musl, the C library of Emscripten and of wasi-libc, as one text: its COPYRIGHT, and
# those that stand in its source files alone, such as Sun's on the mathematical functions, which asks to
# be preserved. A program's `license' then names `SunPro', and `BSD-2-Clause' for TRE, the regular
# expressions, where the program has them; checks.npm asks for both.
#
#   import ./_musl.nix { inherit pkgs; }  ->  {
#     emscripten  wasi-libc    that text, of the C library that links a program
#     from <directory>         the same of a copy of musl's sources
#   }
{ pkgs }:
rec {
  from =
    musl:
    pkgs.runCommand "musl-notices" { nativeBuildInputs = [ pkgs.python3 ]; } ''
      {
        cat ${musl}/COPYRIGHT
        printf '\nIn its source files:\n\n'
        cd ${musl}
        python3 -I ${./_cc/notices.py} . src include arch
      } > $out
      grep -q 'Sun Microsystems' $out
      grep -q 'Ville Laurikari' $out
    '';
  emscripten = from "${pkgs.emscripten}/share/emscripten/system/lib/libc/musl";
  wasi-libc = from "${pkgs.wasilibc.src}/libc-top-half/musl";
}
