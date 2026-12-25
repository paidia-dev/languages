# The licence texts of what a program holds that GHC's WebAssembly backend compiled, one directory:
#
#   <name>.THIRD-PARTY-NOTICES.txt   Hackage's packages; GHC's own libraries and runtime, whose texts
#                                    are nearly all the same; and the C libraries of its sysroot:
#                                    wasi-libc, which holds musl (its texts are the same from version
#                                    to version), and libffi-wasm
#   gmp.LICENSE                      GMP's, which GHC links for its integers
#
# A derivation of its own, so that a change here compiles no program again.
{
  pkgs,
  name,
  # ghc-wasm-meta's compiler.
  ghcWasm,
  # The language's hackage.nix.
  hackage,
  # Libraries from elsewhere, by name: a directory each.
  sources ? { },
  # Whether it holds GMP: GHC 9.14's libraries for WebAssembly do without.
  gmp ? true,
}:
let
  inherit (pkgs) lib;
in
pkgs.runCommand "${name}-licences" { } ''
  mkdir $out deps
  ${lib.concatStrings (
    lib.mapAttrsToList (package: p: ''
      tar xzf ${
        pkgs.fetchurl {
          url = "https://hackage.haskell.org/package/${package}/${package}.tar.gz";
          inherit (p) hash;
        }
      } -C deps
    '') hackage
  )}
  ${lib.concatStrings (
    lib.mapAttrsToList (package: from: ''
      cp -r --no-preserve=mode ${from} deps/${package}
    '') sources
  )}
  notice() { printf '==== %s ====\n\n%s\n\n' "$1" "$2"; }
  {
    for dir in deps/*; do
      f=$(find $dir -maxdepth 2 \( -iname 'licen[cs]e*' -o -iname 'copying*' -o -iname 'copyright*' \) -printf '%d %p\n' \
        | sort | head -n 1 | cut -d ' ' -f 2)
      [ -n "$f" ] || { echo "no licence text for $dir" >&2; exit 1; }
      notice "$(basename $dir)" "$(cat "$f")"
    done
    for f in deps/hashable-*/xxHash-*/xxhash.h; do
      if [ -e "$f" ]; then notice "xxHash, in hashable" "$(sed -n '2,/\*\//p' "$f")"; fi
    done
    # GHC's `text' links simdutf, taken under MIT. GHC's own files do not name it.
    notice "simdutf, in text" "$(cat ${pkgs.simdutf.src}/LICENSE-MIT)"
    sha256sum ${ghcWasm}/lib/doc/*/*/LICENSE > texts
    for hash in $(cut -d ' ' -f 1 texts | sort -u); do
      files=$(grep "^$hash" texts | cut -d ' ' -f 3)
      notice "$(for f in $files; do basename "$(dirname $f)"; done | paste -sd ' ')" \
        "$(cat "$(echo "$files" | head -n 1)")"
    done
    for f in LICENSE{,-APACHE-LLVM,-MIT} libc-top-half/musl/COPYRIGHT \
      libc-bottom-half/cloudlibc/LICENSE fts/musl-fts/COPYING; do
      [ -s ${pkgs.wasilibc.src}/$f ] || { echo "wasi-libc has no $f" >&2; exit 1; }
      notice "wasi-libc/$f" "$(cat ${pkgs.wasilibc.src}/$f)"
    done
    notice libffi-wasm "$(sed 's/<year> <copyright holders>/2022-2026 Cheng Shao/' \
      ${pkgs.spdx-license-list-data.text}/text/MIT.txt)"
  } > $out/${name}.THIRD-PARTY-NOTICES.txt
  ${lib.optionalString gmp "cp ${pkgs.spdx-license-list-data.text}/text/LGPL-3.0-or-later.txt $out/gmp.LICENSE"}
''
