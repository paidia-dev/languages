# clingo built to WebAssembly from its release source, for the Clingo package
# (modules/languages/clingo.nix, docs/plan.md L55): the static libraries of
# clingo, gringo, clasp and their Lua support, with the headers of their own
# classes, which languages/clingo/playground.cpp uses as clingo's own browser
# build does.
#
#   lib/*.a       clingo, gringo, clasp, potassco, luaclingo and Lua
#   include/      their headers, in one tree
#   defines       the compiler flags their headers need
#   licences/     the licence of each part
#
# The build is upstream's CMake build under Emscripten, unpatched, with the
# options of its browser build (its CLINGO_BUILD_WEB target): no threads, no
# Python, Lua inside. Its parsers are generated here, by Bison and re2c.
# -fwasm-exceptions: WebAssembly's own exceptions, which clingo throws in
# ordinary runs, and which Lua's `longjmp' becomes too. -DEMSCRIPTEN: clingo
# asks for this name, which Emscripten no longer defines, to keep its last error
# in a plain variable; the thread-local one traps.
{ pkgs }:
pkgs.stdenv.mkDerivation {
  pname = "clingo-wasm-library";
  inherit (pkgs.clingo) version src;
  nativeBuildInputs = [
    pkgs.bison
    pkgs.cmake
    pkgs.cpio
    pkgs.emscripten
    pkgs.ninja
    pkgs.python3
    pkgs.re2c
  ];
  dontConfigure = true;
  dontFixup = true;
  buildPhase = ''
    runHook preBuild
    # Emscripten builds its C library into a cache on first use.
    export HOME=$TMPDIR EM_CACHE=$TMPDIR/em-cache
    mkdir lua
    tar xf ${pkgs.lua5_4.src} -C lua --strip-components=1
    emmake make -C lua/src a -j$NIX_BUILD_CORES \
      CC=emcc AR="emar rcu" RANLIB=emranlib \
      CFLAGS="-O2 -DNDEBUG -DLUA_COMPAT_5_3 -fwasm-exceptions"
    emcmake cmake -S . -B build -G Ninja \
      -DCMAKE_BUILD_TYPE=Release \
      -DCMAKE_CXX_FLAGS="-fwasm-exceptions -DEMSCRIPTEN" \
      -DCMAKE_CXX_FLAGS_RELEASE="-O2 -DNDEBUG" \
      -DCLINGO_BUILD_APPS=OFF \
      -DCLINGO_BUILD_SHARED=OFF \
      -DCLINGO_BUILD_WITH_PYTHON=OFF \
      -DCLINGO_BUILD_WITH_LUA=ON \
      -DCLINGO_REQUIRE_LUA=ON \
      -DCLASP_BUILD_WITH_THREADS=OFF \
      -DLUA_INCLUDE_DIR=$PWD/lua/src \
      -DLUA_LIBRARIES=$PWD/lua/src/liblua.a
    # Not `all': it has the module for a Lua outside the browser.
    ninja -C build -j$NIX_BUILD_CORES libclingo libgringo libclasp libpotassco libluaclingo
    runHook postBuild
  '';
  installPhase = ''
    runHook preInstall
    mkdir -p $out/{lib,include,licences}
    find build -name '*.a' -exec cp {} $out/lib/ \;
    cp lua/src/liblua.a $out/lib/
    # One tree of headers. The tests have some of their own, several with one name.
    for tree in libclingo libgringo libluaclingo clasp clasp/libpotassco build/clasp \
      third_party/{hopscotch-map,optional,ordered-map,sparse-map,variant,wide-integer}/include; do
      if [ -d $tree ]; then
        (cd $tree && find . -path ./tests -prune -o \( -name '*.h' -o -name '*.hh' -o -name '*.hpp' -o -name '*.inl' \) -print | cpio -pdm --quiet $out/include)
      fi
    done
    grep -oE -m1 -- '-DCLINGO_MAP_TYPE=[0-9]+' build/build.ninja > $out/defines
    echo "-DEMSCRIPTEN -DCLINGO_NO_VISIBILITY -DLUACLINGO_NO_VISIBILITY -DCLINGO_WITH_LUA" >> $out/defines
    cp LICENSE.md $out/licences/clingo.LICENSE
    cp clasp/LICENSE $out/licences/clasp.LICENSE
    cp clasp/libpotassco/LICENSE $out/licences/potassco.LICENSE
    cp third_party/hopscotch-map/LICENSE $out/licences/hopscotch-map.LICENSE
    cp third_party/ordered-map/LICENSE $out/licences/ordered-map.LICENSE
    cp third_party/sparse-map/LICENSE $out/licences/sparse-map.LICENSE
    cp third_party/optional/COPYING $out/licences/optional.LICENSE
    cp third_party/variant/LICENSE.md $out/licences/variant.LICENSE
    cp third_party/wide-integer/LICENSE_1_0.txt $out/licences/wide-integer.LICENSE
    # The end of lua.h is Lua's licence.
    sed -n '/^\* Copyright (C)/,/^\*\*\*/p' lua/src/lua.h > $out/licences/lua.LICENSE
    test -s $out/licences/lua.LICENSE
    runHook postInstall
  '';
}
