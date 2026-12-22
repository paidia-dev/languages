# The four solvers inside the MiniZinc package (modules/languages/minizinc.nix,
# docs/plan.md L55), each built to WebAssembly from its release source as
# static libraries, one derivation each:
#
#   gecode    finite domains, and floats in part; what a run takes by itself
#   chuffed   finite domains with learning
#   highs     linear and mixed integer programs
#   cbc       the same, by COIN-OR: Cbc on Clp, Cgl, Osi and CoinUtils
#
# The versions are those of MiniZinc's own `vendor.lock'. The sources are
# nixpkgs' where it has that release, unpatched. Cbc and its libraries are under
# the EPL-2.0, which this repository takes for unmodified code only.
#
# The options are those of MiniZinc's own browser build
# (github.com/MiniZinc/minizinc-vendor), but for two: -O2, where it optimises
# for size, as a search is what the reader waits for; and -fwasm-exceptions,
# WebAssembly's own exceptions, where it has Emscripten's older ones, which
# call out to JavaScript around each call that may throw.
{ pkgs, cbcSource }:
let
  cxxflags = "-O2 -DNDEBUG -fwasm-exceptions";
  # Emscripten builds its C library into a cache on first use.
  setup = ''
    runHook preBuild
    export HOME=$TMPDIR EM_CACHE=$TMPDIR/em-cache
  '';
  cmakeSolver =
    {
      name,
      flags ? [ ],
      nativeBuildInputs ? [ ],
      postInstall ? "",
    }:
    pkgs.stdenv.mkDerivation {
      pname = "${name}-wasm";
      inherit (pkgs.${name}) version src;
      nativeBuildInputs = [
        pkgs.cmake
        pkgs.emscripten
        pkgs.ninja
        pkgs.python3
      ]
      ++ nativeBuildInputs;
      dontConfigure = true;
      dontFixup = true;
      buildPhase = ''
        ${setup}
        emcmake cmake -S . -B build-wasm -G Ninja \
          -DCMAKE_BUILD_TYPE=Release \
          -DCMAKE_C_FLAGS=-fwasm-exceptions \
          -DCMAKE_CXX_FLAGS=-fwasm-exceptions \
          -DCMAKE_C_FLAGS_RELEASE="-O2 -DNDEBUG" \
          -DCMAKE_CXX_FLAGS_RELEASE="-O2 -DNDEBUG" \
          -DCMAKE_INSTALL_PREFIX=$out \
          ${pkgs.lib.concatStringsSep " " flags}
        ninja -C build-wasm -j$NIX_BUILD_CORES
        runHook postBuild
      '';
      installPhase = ''
        runHook preInstall
        ninja -C build-wasm install
        mkdir -p $out/licences
        cp LICENSE* $out/licences/${name}.LICENSE
        ${postInstall}
        runHook postInstall
      '';
    };
in
{
  gecode = cmakeSolver {
    name = "gecode";
    nativeBuildInputs = [ pkgs.perl ];
    flags = [
      "-DGECODE_BUILD_SHARED=OFF"
      "-DGECODE_BUILD_STATIC=ON"
      "-DGECODE_ENABLE_GIST=OFF"
      "-DGECODE_ENABLE_QT=OFF"
      "-DGECODE_ENABLE_CPPROFILER=OFF"
      "-DGECODE_ENABLE_MPFR=OFF"
      "-DGECODE_ENABLE_EXAMPLES=OFF"
      "-DBUILD_TESTING=OFF"
    ];
    postInstall = "cp gecode/third-party/boost/LICENSE_1_0.txt $out/licences/boost.LICENSE";
  };

  chuffed = cmakeSolver {
    name = "chuffed";
    # Two files are MiniSat's, each with its notice at its start.
    postInstall = ''
      for file in heap ParseUtils; do
        sed '/\*\//q' chuffed/support/$file.h
      done > $out/licences/minisat.LICENSE
      test $(grep -c "Permission is hereby granted" $out/licences/minisat.LICENSE) = 2
    '';
  };

  highs = cmakeSolver {
    name = "highs";
    flags = [
      "-DEMSCRIPTEN_SYSTEM_PROCESSOR=wasm32"
      "-DBUILD_SHARED_LIBS=OFF"
      "-DFAST_BUILD=ON"
      "-DZLIB=OFF"
      "-DBUILD_TESTING=OFF"
    ];
    postInstall = ''
      cp extern/pdqsort/license.txt $out/licences/pdqsort.LICENSE
      cp highs/pdlp/cupdlp/LICENSE $out/licences/cupdlp.LICENSE
    '';
  };

  # COIN-OR's own configure scripts, library by library, as its coinbrew runs
  # them.
  cbc = pkgs.stdenv.mkDerivation {
    pname = "cbc-wasm";
    version = "2.10.13";
    src = cbcSource;
    nativeBuildInputs = [
      pkgs.emscripten
      pkgs.pkg-config
      pkgs.python3
    ];
    dontConfigure = true;
    dontFixup = true;
    buildPhase = ''
      ${setup}
      export PKG_CONFIG_PATH=$out/lib/pkgconfig EM_PKG_CONFIG_PATH=$out/lib/pkgconfig
      mkdir -p $out/licences
      build() {
        cp -r --no-preserve=mode "$2" "$TMPDIR/$1"
        chmod -R u+x "$TMPDIR/$1"
        # Their own config.sub is older than Emscripten.
        find "$TMPDIR/$1" -name config.sub -exec cp ${pkgs.gnu-config}/config.sub {} \;
        cd "$TMPDIR/$1/$1"
        emconfigure ./configure --prefix=$out --host=wasm32-unknown-emscripten \
          --enable-static --disable-shared --disable-dependency-tracking \
          --disable-bzlib --disable-zlib \
          --without-blas --without-lapack --without-mumps --without-glpk \
          --without-asl --without-amd --without-cholmod --without-readline \
          CFLAGS="-O2 -DNDEBUG -fwasm-exceptions" \
          CXXFLAGS="${cxxflags} -std=c++14"
        emmake make -j$NIX_BUILD_CORES
        emmake make install
        cp ../LICENSE $out/licences/$1.LICENSE
        cd "$TMPDIR"
      }
      build CoinUtils ${pkgs.coin-utils.src}
      build Osi ${pkgs.osi.src}
      build Clp ${pkgs.clp.src}
      build Cgl ${pkgs.cgl.src}
      build Cbc $src
      runHook postBuild
    '';
    installPhase = ''
      runHook preInstall
      test -e $out/lib/libCbcSolver.a
      runHook postInstall
    '';
  };
}
