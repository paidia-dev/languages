# SWI-Prolog built to WebAssembly from its release source, for the Prolog
# package (modules/languages/prolog.nix, the framework's docs/plan.md D43, L26).
#
#   version   SWI-Prolog's release
#   src       the release's source tarball (swipl-<version>.tar.gz, with its
#             packages), pinned by hash
#   wasm      swipl-web.js (Emscripten's loader with SWI-Prolog's own
#             JavaScript interface, src/wasm/prolog.js, a classic script that
#             defines `SWIPL`), swipl-web.wasm and swipl-web.data (the boot
#             file and the libraries, compiled to .qlf)
#   licences  the licence notices of everything linked in
#
# The build is upstream's: its CMake build with Emscripten's toolchain file,
# which sets the port (cmake/port/Emscripten.cmake: single-threaded, no
# signals, the foreign packages linked in statically) and the targets
# (cmake/EmscriptenTargets.cmake). CMake runs the WebAssembly `swipl` under
# Node.js to compile the boot file and the libraries, as a native build runs
# its own `swipl`. The flags are those of SWI-Prolog's npm build (the
# `swipl-wasm` package's Dockerfile): no GMP (LibBF, MIT, gives unbounded
# integers and rationals), no documentation, the libraries as .qlf without
# their .pl sources. Only `swipl-web` is built, the target with a separate
# data file. The packages are upstream's set for WebAssembly
# (cmake/PackageSelection.cmake: clpqr, plunit, chr, clib, http with sgml
# and json, semweb, pcre, utf8proc).
#
# One patch, toward a reproducible image: under Emscripten, boot/init.pl's
# `'$stage_id'` is a random number, and every .qlf and boot.prc records the
# staging name it was written under. `postPatch` takes the branch upstream
# uses on every other platform, the process id: Emscripten's is a constant,
# and a staging name need only differ between files, which it does by the
# file's name. Two builds still differ in boot.prc and a few .qlf files (L26
# says why).
#
# The C libraries are built first, each with its own build system under
# Emscripten, from nixpkgs' sources: zlib (mandatory), PCRE2 (library(pcre))
# and utf8proc (library(unicode), which the npm build leaves out).
#
# Licences: SWI-Prolog and its packages BSD-2-Clause, with others' files in them (David M. Gay's
# conversion of numbers `dtoa', Brian Gladman's SHA and HMAC, Aladdin's MD5 and minizip Zlib, NetBSD's
# crypt BSD-3-Clause, Kamp's MD5 passwords Beerware, MurmurHash in the public domain), LibBF MIT, zlib Zlib,
# PCRE2 BSD-3-Clause WITH PCRE2-exception, utf8proc MIT (its Unicode data
# under Unicode's data-files notice),
# Emscripten's runtime and the MiniLZ4 in it MIT, musl MIT.
{ pkgs }:
let
  version = "11.0.3";

  src = pkgs.fetchurl {
    url = "https://www.swi-prolog.org/download/stable/src/swipl-${version}.tar.gz";
    hash = "sha256-3gStUugNiaPq4a0gXsCvdWHZBYutEUi8DheSmt0aJwc=";
  };

  inherit (pkgs) emscripten;

  # A static library of `srcDrv`, built by `script` with Emscripten into $out
  # (include/, lib/, lib/pkgconfig/), with its licence file `licence` as
  # $out/<name>.LICENSE.
  emLibrary =
    name: srcDrv: licence: script:
    pkgs.stdenv.mkDerivation {
      name = "${name}-wasm";
      src = srcDrv;
      nativeBuildInputs = [
        emscripten
        pkgs.cmake
        pkgs.ninja
      ];
      dontConfigure = true;
      dontFixup = true;
      buildPhase = ''
        runHook preBuild
        export HOME=$TMPDIR EM_CACHE=$TMPDIR/em-cache
        ${script}
        cp ${licence} $out/${name}.LICENSE
        runHook postBuild
      '';
      dontInstall = true;
    };

  zlib = emLibrary "zlib" pkgs.zlib.src "LICENSE" ''
    emconfigure ./configure --static --prefix=$out
    emmake make -j$NIX_BUILD_CORES install
  '';

  pcre2 = emLibrary "pcre2" pkgs.pcre2.src "LICENCE.md" ''
    emcmake cmake -B build -G Ninja -DCMAKE_BUILD_TYPE=Release \
      -DCMAKE_INSTALL_PREFIX=$out -DBUILD_SHARED_LIBS=OFF \
      -DPCRE2_BUILD_PCRE2GREP=OFF -DPCRE2_BUILD_TESTS=OFF -DPCRE2GREP_SUPPORT_JIT=OFF
    ninja -C build install
  '';

  utf8proc = emLibrary "utf8proc" pkgs.utf8proc.src "LICENSE.md" ''
    emcmake cmake -B build -G Ninja -DCMAKE_BUILD_TYPE=Release \
      -DCMAKE_INSTALL_PREFIX=$out -DBUILD_SHARED_LIBS=OFF
    ninja -C build install
  '';

  deps = pkgs.symlinkJoin {
    name = "swipl-wasm-deps";
    paths = [
      zlib
      pcre2
      utf8proc
    ];
  };

  wasm = pkgs.stdenv.mkDerivation {
    pname = "swipl-wasm";
    inherit version src;
    postPatch = ''
      substituteInPlace boot/init.pl \
        --replace-fail "Id is random(1<<30)." "current_prolog_flag(pid, Id)."
    '';
    nativeBuildInputs = [
      emscripten
      pkgs.cmake
      pkgs.ninja
      pkgs.nodejs
      # Unwrapped: nixpkgs' wrapper replaces PKG_CONFIG_PATH.
      pkgs.pkg-config-unwrapped
      pkgs.rsync
    ];
    dontConfigure = true;
    dontFixup = true;
    buildPhase = ''
      runHook preBuild
      export HOME=$TMPDIR EM_CACHE=$TMPDIR/em-cache
      # utf8proc's .pc file (the toolchain file sets PKG_CONFIG_LIBDIR to its
      # sysroot; PKG_CONFIG_PATH comes first).
      export PKG_CONFIG_PATH=${deps}/lib/pkgconfig
      emcmake cmake -B build.wasm -G Ninja \
        -DCMAKE_BUILD_TYPE=Release \
        -DCMAKE_FIND_ROOT_PATH=${deps} \
        -DUSE_GMP=OFF \
        -DINSTALL_DOCUMENTATION=OFF \
        -DINSTALL_QLF=ON \
        -DINSTALL_PROLOG_SRC=OFF
      ninja -C build.wasm -j$NIX_BUILD_CORES swipl-web
      runHook postBuild
    '';
    installPhase = ''
      mkdir $out
      cp build.wasm/src/swipl-web.{js,wasm,data} $out/
    '';
  };

  # The licences of what the module and its libraries hold.
  licences = pkgs.runCommand "swipl-licences-${version}" { nativeBuildInputs = [ pkgs.python3 ]; } ''
    mkdir $out swipl
    tar xzf ${src} -C swipl --strip-components=1
    cd swipl
    {
      cat LICENSE
      printf '\nThe files name these holders of the copyright:\n\n'
      python3 -I ${./holders.py} boot library src packages/{chr,clib,clpqr,http,json,pcre,plunit,semweb,sgml,utf8proc}
    } > $out/swipl.LICENSE
    # What its sources take from others.
    {
      python3 -I ${../_cc/notices.py} . src/os/dtoa.c src/libbf src/minizip/{crypt.h,ioapi.c,unzip.c,zip.c} \
        packages/clib/{bsd-crypt.c,md5.c,md5.h,sha1} packages/semweb/murmur.c
      printf '%s\npackages/clib/md5passwd.c\n\n' "$(printf '=%.0s' {1..78})"
      sed -n '2,/\*\//s/^ \*\/\{0,1\} \{0,1\}//p' packages/clib/md5passwd.c
    } > $out/swipl-parts.LICENSE
    for holder in 'David M. Gay' 'Fabrice Bellard' 'Gilles Vollant' 'Regents' 'Aladdin' 'Brian Gladman' 'BEER-WARE'; do
      grep -q "$holder" $out/swipl-parts.LICENSE || { echo "no notice of $holder" >&2; exit 1; }
    done
    cp ${deps}/*.LICENSE $out/
    cp ${import ../_mini-lz4.nix { inherit pkgs; }} $out/mini-lz4.LICENSE
    cp ${emscripten}/share/emscripten/LICENSE $out/emscripten.LICENSE
    cp ${(import ../_musl.nix { inherit pkgs; }).emscripten} $out/musl.LICENSE
  '';
in
{
  inherit
    licences
    version
    src
    wasm
    ;
}
