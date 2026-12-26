# The notices that travel with the Ruby package (modules/languages/ruby.nix), as a directory:
# those of wasm.nix's `licenses/` (Ruby, its LEGAL file, TypeProf, minitest, libyaml, wasi-libc) and
#
#   <gem>.LICENSE       each gem whose text or holder is not Ruby's own: csv, RBS,
#                       repl_type_completor and others
#   bigdecimal.LICENSE  the one gem of wasm.nix that is built into the module
#   prism.LICENSE       Ruby's parser: Ruby's source holds it without its licence
#   xxhash.LICENSE      Prism's hash is written after xxHash's specification and says so only in its source
#   utf8-decoder.LICENSE, ccan.LICENSE
#                       C code in Prism, RBS and Ruby that LEGAL does not name or quotes in part
#   musl.COPYRIGHT, cloudlibc.LICENSE, wasi-libc.LICENSE
#                       what wasi-libc is made of
{ pkgs, ruby-wasm }:
let
  # Of the version in Ruby's source (prism/version.h).
  prism = pkgs.fetchurl {
    name = "prism.LICENSE";
    url = "https://raw.githubusercontent.com/ruby/prism/v2.3.0/LICENSE.md";
    hash = "sha256-rW0r8QpmHLpM+pysvg/JtUvvOu3Iu03wRSSQdT9wIcs=";
  };
  wasi-libc = pkgs.pkgsCross.wasi32.wasilibc.src;
in
pkgs.runCommand "ruby-licenses" { } ''
  mkdir $out src
  cp --no-preserve=mode ${ruby-wasm}/licenses/* $out/

  tar -xf ${ruby-wasm.src} -C src --strip-components=1 --wildcards \
    '*/ccan/licenses/BSD-MIT' '*/prism/encoding.c' '*/prism/version.h' \
    '*/.bundle/gems/bigdecimal-*/LICENSE'
  grep -q '"2.3.0"' src/prism/version.h || { echo "another Prism: move its licence" >&2; exit 1; }
  cp ${prism} $out/prism.LICENSE
  cp ${pkgs.xxHash.src}/LICENSE $out/xxhash.LICENSE
  cp src/ccan/licenses/BSD-MIT $out/ccan.LICENSE
  cp src/.bundle/gems/bigdecimal-*/LICENSE $out/bigdecimal.LICENSE
  sed -n '/^ \* Copyright (c) .* Bjoern Hoehrmann/,/\*\//p' src/prism/encoding.c \
    | sed 's|^ \*/\?\( \|$\)||' > $out/utf8-decoder.LICENSE
  grep -q 'THE SOFTWARE IS PROVIDED' $out/utf8-decoder.LICENSE

  for gem in ${ruby-wasm}/gems/*; do
    for file in $gem/LICENSE* $gem/BSDL; do
      [ -e "$file" ] || continue
      cmp -s "$file" $out/ruby.LICENSE || cp "$file" $out/$(basename $gem).LICENSE
    done
  done

  cp ${
    (import ../_musl.nix { inherit pkgs; }).from "${wasi-libc}/libc-top-half/musl"
  } $out/musl.COPYRIGHT
  cp ${wasi-libc}/libc-bottom-half/cloudlibc/LICENSE $out/cloudlibc.LICENSE
  cp ${wasi-libc}/LICENSE $out/wasi-libc.LICENSE
  # Ruby's tables of characters come from Unicode's data.
  cp ${pkgs.spdx-license-list-data.text}/text/Unicode-3.0.txt $out/unicode.LICENSE
''
