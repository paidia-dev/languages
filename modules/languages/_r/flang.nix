# LLVM Flang for WebAssembly, webR's Fortran compiler (_r/r.nix): nixpkgs' Flang, built again with
# webR's small patches, over nixpkgs' own LLVM, MLIR and Clang.
#
#   flang     the compiler, for `--target=wasm32-unknown-emscripten'
#   runtime   libflang_rt.runtime.a and Fortran's own modules, for that target
#
# Built from source since no one publishes a Flang with these patches. Flang alone is some 1,500
# large C++ files.
{
  pkgs,
  lib,
  libs,
}:
let
  llvm = pkgs.llvmPackages_23;

  # With the patches, and only where they were made for: no fuzz.
  patched =
    name: src:
    pkgs.applyPatches {
      name = "${name}-${llvm.release_version}";
      inherit src;
      patches = [
        ./flang-wasm32.patch
        ./flang-common.patch
      ];
      patchFlags = [
        "-p1"
        "-F0"
      ];
    };
  src = patched "flang-wasm-src" llvm.flang-unwrapped.src;

  flang = llvm.flang-unwrapped.overrideAttrs (old: {
    pname = "flang-wasm";
    inherit src;
    sourceRoot = "${src.name}/flang";
    cmakeFlags = old.cmakeFlags ++ [
      (lib.cmakeBool "FLANG_INCLUDE_DOCS" false)
    ];
  });

  runtime = pkgs.stdenv.mkDerivation {
    pname = "flang-rt-wasm";
    version = llvm.release_version;
    src = patched "flang-rt-wasm-src" llvm.flang-rt.src;
    nativeBuildInputs = [
      flang
      pkgs.cmake
      pkgs.emscripten
      pkgs.ninja
      pkgs.python3
    ];
    dontFixup = true;
    configurePhase = ''
      runHook preConfigure
      ${libs.useCache}
      export CFLAGS="-O2 -fPIC" CXXFLAGS="-O2 -fPIC -fno-exceptions"
      emcmake cmake -G Ninja -S runtimes -B build -DCMAKE_BUILD_TYPE=Release -DCMAKE_INSTALL_PREFIX=$out \
        -DLLVM_DIR=${lib.getDev llvm.libllvm}/lib/cmake/llvm \
        -DLLVM_ENABLE_RUNTIMES=flang-rt \
        -DLLVM_DEFAULT_TARGET_TRIPLE=wasm32-unknown-emscripten \
        -DCMAKE_Fortran_COMPILER=${flang}/bin/flang \
        -DCMAKE_Fortran_COMPILER_WORKS=yes \
        -DCMAKE_Fortran_COMPILER_SUPPORTS_F90=yes \
        -DCMAKE_Fortran_FLAGS="--target=wasm32-unknown-emscripten -fPIC" \
        -DFLANG_RT_INCLUDE_TESTS=OFF \
        -DFLANG_RT_FORTRAN_MODULES=ON
      runHook postConfigure
    '';
    buildPhase = "ninja -C build -j$NIX_BUILD_CORES";
    installPhase = ''
      ninja -C build install
      mkdir -p $out/lib
      find $out build -name 'libflang_rt.runtime.a' -exec cp -n {} $out/lib/ \;
      test -f $out/lib/libflang_rt.runtime.a
    '';
  };
in
{
  inherit flang runtime src;
}
