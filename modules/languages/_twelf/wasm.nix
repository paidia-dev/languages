# Twelf for WebAssembly: `twelf.wasm', Twelf's front end compiled by MLton's own backend for WASI
# (mlton-wasi.nix), with the interface of languages/twelf/sml/paidia.sml in place of Twelf's own
# build/twelf-wasi.sml. The file list is Twelf's (build/twelf-core-mlton.mlb), as for its own
# `make wasi'. Two patches, of one line each, which say why: subsignatures.patch, errors.patch.
#
# MLton stops at the object files (`-stop o'), as its script for libraries knows no `ld -r' for
# WebAssembly, and clang links them as a reactor: a module whose functions the page calls.
#
# The commit is of Twelf's main branch: the last release, 1.7.1, is of 2011 and has no WASI build.
# To move: change `rev', `date' and the hash.
{
  inputs,
  lib,
  pkgs,
}:
let
  mltonWasi = import ./mlton-wasi.nix { inherit inputs lib pkgs; };
  target = "${mltonWasi}/lib/mlton/targets/wasm32-wasi";
  rev = "4224d07cf7a32f69321fd0878043e84539163ee0";
in
pkgs.stdenvNoCC.mkDerivation {
  pname = "twelf-wasm";
  version = "1.7.1-unstable-2026-09-08";
  src = pkgs.fetchFromGitHub {
    owner = "standardml";
    repo = "twelf";
    inherit rev;
    hash = "sha256-BYLcRkASDiqw06b8jNrNN1l0igAz8kKiYFJ1tjdLk5Y=";
  };
  nativeBuildInputs = [
    mltonWasi
    mltonWasi.cross
  ];
  patches = [
    ./subsignatures.patch
    ./errors.patch
  ];
  patchFlags = [
    "-p1"
    "-F0"
  ];
  postPatch = ''
    # What bin/buildid writes from svnversion, the date and the machine's name.
    cat > src/frontend/buildid.sml << 'EOS'
    structure BuildId =
    struct
      val revision = "${lib.substring 0 7 rev}"
      val date = "2026-09-08"
      val hostname = "wasi"
    end
    EOS
    cp ${../../../languages/twelf/sml/paidia.sml} build/paidia.sml
    printf '%s\n' twelf-core-mlton.mlb paidia.sml > build/paidia.mlb
  '';
  buildPhase = ''
    runHook preBuild
    mkdir objects
    mlton -default-ann 'nonexhaustiveMatch ignore' -default-ann 'nonexhaustiveBind ignore' \
      -default-ann 'allowFFI true' -target wasm32-wasi -format library -libname twelf -pi-style npi \
      -output objects/twelf -stop o build/paidia.mlb
    # The runtime and the libraries as MLton itself links them. Twelf may use 2 GB.
    wasm32-wasi-clang -O2 -mexec-model=reactor -s -o twelf.wasm objects/*.o \
      ${target}/lib{mlton,gdtoa}-npi.a -L${mltonWasi.gmp}/lib -lgmp -lm \
      -lwasi-emulated-{signal,process-clocks,getpid} \
      -Wl,--export={twelf_open,allocate,check,outline},--max-memory=2147483648
    runHook postBuild
  '';
  installPhase = ''
    mkdir $out
    cp twelf.wasm $out/
    cp LICENSE $out/twelf.LICENSE
    cp ${pkgs.spdx-license-list-data.text}/text/LGPL-3.0-or-later.txt $out/gmp.LICENSE
    # The licences of what is linked in: MLton's runtime and Basis Library, with the parts of it that
    # come from SML/NJ and the ML Kit; gdtoa; and wasi-libc, which holds musl (its texts are the same
    # from version to version).
    for f in ${mltonWasi.src}/doc/license/{MLton,NEC,NJ,MLKit,gdtoa}-LICENSE; do
      [ -s "$f" ] || { echo "MLton has no $f" >&2; exit 1; }
      printf '==== MLton: %s ====\n\n%s\n\n' "$(basename $f)" "$(cat $f)"
    done > $out/twelf.THIRD-PARTY-NOTICES.txt
    for f in LICENSE{,-APACHE-LLVM,-MIT} libc-top-half/musl/COPYRIGHT \
      libc-bottom-half/cloudlibc/LICENSE; do
      [ -s ${pkgs.wasilibc.src}/$f ] || { echo "wasi-libc has no $f" >&2; exit 1; }
      printf '==== wasi-libc/%s ====\n\n%s\n\n' $f "$(cat ${pkgs.wasilibc.src}/$f)"
    done >> $out/twelf.THIRD-PARTY-NOTICES.txt
  '';
  dontFixup = true;
  passthru = { inherit mltonWasi; };
}
