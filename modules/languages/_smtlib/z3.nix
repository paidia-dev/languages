# Z3 built to WebAssembly from its release source, for the SMT-LIB package
# (modules/languages/smtlib.nix, docs/plan.md L40): `libz3.a' with the headers
# of its own classes, which playground.cpp uses as Z3's own shell does.
#
#   lib/libz3.a   the solver, single-threaded
#   include/      the headers in Z3's src/ and the ones its build generates
#   defines       the macros the build passed, which the headers depend on
#   LICENSE.txt   Z3's licence (MIT)
#
# The build is upstream's CMake build under Emscripten:
#   Z3_SINGLE_THREADED   no threads and no locks, as upstream's npm build
#   Z3_POLLING_TIMER     a time limit is checked while solving, not by a timer
#                        thread, which the page's frame cannot start
#   -fwasm-exceptions    WebAssembly's own exceptions, as upstream's build for
#                        Pyodide: Z3 throws in ordinary runs
#
# One patch, polling-timers.patch: with a polled timer some searches never
# stopped at their time limit and others stopped too early. It says more.
{ pkgs, src }:
pkgs.stdenv.mkDerivation {
  name = "z3-wasm";
  inherit src;
  patches = [ ./polling-timers.patch ];
  nativeBuildInputs = [
    pkgs.emscripten
    pkgs.cmake
    pkgs.ninja
    pkgs.python3
    pkgs.cpio
  ];
  dontConfigure = true;
  dontFixup = true;
  buildPhase = ''
    runHook preBuild
    # Emscripten builds its C library into a cache on first use.
    export HOME=$TMPDIR EM_CACHE=$TMPDIR/em-cache
    emcmake cmake -S . -B build -G Ninja \
      -DCMAKE_BUILD_TYPE=Release \
      -DCMAKE_CXX_FLAGS=-fwasm-exceptions \
      -DCMAKE_CXX_FLAGS_RELEASE="-O2 -DNDEBUG" \
      -DZ3_BUILD_LIBZ3_SHARED=OFF \
      -DZ3_SINGLE_THREADED=ON \
      -DZ3_POLLING_TIMER=ON \
      -DZ3_BUILD_EXECUTABLE=OFF \
      -DZ3_BUILD_TEST_EXECUTABLES=OFF \
      -DZ3_ENABLE_EXAMPLE_TARGETS=OFF \
      -DZ3_INCLUDE_GIT_HASH=OFF \
      -DZ3_INCLUDE_GIT_DESCRIBE=OFF
    ninja -C build -j$NIX_BUILD_CORES libz3
    runHook postBuild
  '';
  installPhase = ''
    runHook preInstall
    mkdir -p $out/lib $out/include
    cp build/libz3.a $out/lib/
    for tree in src build/src; do
      (cd $tree && find . -name '*.h' -o -name '*.hpp' -o -name '*.def' | cpio -pdm --quiet $out/include)
    done
    grep -m1 -oP '^  DEFINES = \K.*' build/build.ninja > $out/defines
    cp LICENSE.txt $out/
    runHook postInstall
  '';
}
