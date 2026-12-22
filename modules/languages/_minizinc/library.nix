# MiniZinc built to WebAssembly from its release source, for the MiniZinc
# package (modules/languages/minizinc.nix, docs/plan.md L55): its library with
# the four solvers of ./solvers.nix inside.
#
#   lib/libmzn.a      the compiler and the drivers of the solvers
#   include/          its headers
#   share/minizinc/   the standard library and what each solver adds to it
#   licences/         MiniZinc's licence, and those of the sources inside it
#
# The build is upstream's CMake build under Emscripten, unpatched. Its two
# downloads, tree-sitter and tree-feller, are inputs of the flake. Its parsers
# are generated here, by Bison and Flex. -O2 and -fwasm-exceptions: as in
# ./solvers.nix.
{
  pkgs,
  version,
  src,
  treeSitter,
  treeFeller,
  solvers,
}:
pkgs.stdenv.mkDerivation {
  pname = "minizinc-wasm-library";
  inherit version src;
  nativeBuildInputs = [
    pkgs.bison
    pkgs.cmake
    pkgs.emscripten
    pkgs.flex
    pkgs.ninja
    pkgs.python3
  ];
  dontConfigure = true;
  dontFixup = true;
  buildPhase = ''
    runHook preBuild
    # Emscripten builds its C library into a cache on first use.
    export HOME=$TMPDIR EM_CACHE=$TMPDIR/em-cache
    cp -r --no-preserve=mode ${treeSitter} $TMPDIR/tree-sitter
    cp -r --no-preserve=mode ${treeFeller} $TMPDIR/tree-feller
    emcmake cmake -S . -B build-wasm -G Ninja \
      -DCMAKE_BUILD_TYPE=Release \
      -DCMAKE_C_FLAGS=-fwasm-exceptions \
      -DCMAKE_CXX_FLAGS=-fwasm-exceptions \
      -DCMAKE_C_FLAGS_RELEASE="-O2 -DNDEBUG" \
      -DCMAKE_CXX_FLAGS_RELEASE="-O2 -DNDEBUG" \
      -DCMAKE_FIND_ROOT_PATH=/ \
      -DFETCHCONTENT_FULLY_DISCONNECTED=ON \
      -DFETCHCONTENT_SOURCE_DIR_TREE-SITTER=$TMPDIR/tree-sitter \
      -DFETCHCONTENT_SOURCE_DIR_TREE_FELLER=$TMPDIR/tree-feller \
      -DGecode_ROOT=${solvers.gecode} \
      -Dchuffed_ROOT=${solvers.chuffed} \
      -DHIGHS_ROOT=${solvers.highs} \
      -DOsiCBC_ROOT=${solvers.cbc}
    grep -E '^(Gecode_DIR|chuffed_DIR|HIGHS_DIR|OSICBC_LIBRARY)' build-wasm/CMakeCache.txt || true
    ninja -C build-wasm -j$NIX_BUILD_CORES mzn
    # Every solver is inside: a missing one is no error of the build's.
    for solver in GECODE CHUFFED HIGHS OSICBC; do
      grep -q -- "-DHAS_$solver" build-wasm/build.ninja
    done
    runHook postBuild
  '';
  installPhase = ''
    runHook preInstall
    mkdir -p $out/{lib,licences} $out/share/minizinc
    cp build-wasm/libmzn.a $out/lib/
    cp -r include $out/include
    cp -r --no-preserve=mode build-wasm/include/minizinc/. $out/include/minizinc/
    cp -r share/minizinc/{std,linear,gecode_presolver} $out/share/minizinc/
    cp -r --no-preserve=mode build-wasm/share/minizinc/{chuffed_internal,solvers} $out/share/minizinc/
    cp LICENSE.txt $out/licences/minizinc.LICENSE
    cp $TMPDIR/tree-sitter/LICENSE $out/licences/tree-sitter.LICENSE
    cp $TMPDIR/tree-feller/LICENSE $out/licences/tree-feller.LICENSE
    cp $TMPDIR/tree-sitter/lib/src/unicode/LICENSE $out/licences/icu.LICENSE
    # The comment at its start.
    sed -n '/^\/\*/,/\*\//p;/\*\//q' lib/thirdparty/miniz.c > $out/licences/miniz.LICENSE
    grep -q "Permission is hereby granted" $out/licences/miniz.LICENSE
    cp ${solvers.gecode}/licences/* ${solvers.chuffed}/licences/* \
      ${solvers.highs}/licences/* ${solvers.cbc}/licences/* $out/licences/
    runHook postInstall
  '';
}
