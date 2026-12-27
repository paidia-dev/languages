# MLton 20241230 with its own target `wasm32-wasi' (MLton's guide, RunningOnWASI): nixpkgs' MLton,
# and beside its native runtime the same release's runtime and Basis Library built for WASI by
# MLton's own makefile, with wasi-sdk's clang and wasmtime (ghc-wasm-meta's, as Haskell and Koka use them) and GMP
# built for WASI. `mlton -target wasm32-wasi' then compiles a program through MLton's C code
# generator. No patch.
#
# `-fwrapv-pointer': the C that MLton 20241230 generates adds offsets to pointers in a way that C
# leaves undefined and that clang 20 and later break (fixed in MLton's sources on 2025-12-31, after
# the release).
{
  inputs,
  lib,
  pkgs,
}:
let
  mlton = pkgs.mlton20241230;
  wasiSdk = pkgs.callPackage "${inputs.ghc-wasm-meta}/pkgs/wasi-sdk.nix" { };
  wasmtime = pkgs.callPackage "${inputs.ghc-wasm-meta}/pkgs/wasmtime.nix" { };
  # The names MLton gives a cross compiler's tools: the target before each.
  cross = pkgs.symlinkJoin {
    name = "wasm32-wasi-tools";
    paths = lib.mapAttrsToList pkgs.writeShellScriptBin {
      wasm32-wasi-clang = ''exec ${wasiSdk}/bin/wasm32-wasi-clang -fwrapv-pointer "$@"'';
      wasm32-wasi-ar = ''exec ${wasiSdk}/bin/llvm-ar "$@"'';
      wasm32-wasi-ranlib = ''exec ${wasiSdk}/bin/llvm-ranlib "$@"'';
    };
  };

  gmp = pkgs.stdenvNoCC.mkDerivation {
    pname = "gmp-wasi";
    inherit (pkgs.gmp) version src;
    nativeBuildInputs = [
      pkgs.m4
      cross
    ];
    # The programs that configure and make run on the building machine.
    depsBuildBuild = [ pkgs.stdenv.cc ];
    configurePhase = ''
      runHook preConfigure
      ./configure --prefix=$out --host=wasm32-wasi --disable-assembly --disable-shared \
        CC=wasm32-wasi-clang NM=${wasiSdk}/bin/llvm-nm CC_FOR_BUILD=cc \
        CFLAGS="-O2 -D_WASI_EMULATED_SIGNAL" LDFLAGS=-lwasi-emulated-signal
      runHook postConfigure
    '';
    enableParallelBuilding = true;
    dontFixup = true;
  };
in
pkgs.stdenvNoCC.mkDerivation {
  pname = "mlton-wasi";
  inherit (mlton) version src;
  nativeBuildInputs = [
    pkgs.which
    cross
    # The makefile runs a few programs built for WASI, which print the target's constants.
    wasmtime
  ];
  depsBuildBuild = [ pkgs.stdenv.cc ];
  dontConfigure = true;
  buildPhase = ''
    runHook preBuild
    find . -type f -name '*' ! -name '*.tgz' -exec sed -i "s@/usr/bin/env bash@$(type -p bash)@" {} +
    export HOME=$TMPDIR
    cp -r ${mlton} $out
    chmod -R u+w $out
    make CC=clang AR=ar RANLIB=ranlib TARGET_OS=wasi TARGET_ARCH=wasm32 TARGET=wasm32-wasi WITH_GMP_DIR=${gmp} \
      MLTON_VERSION=${mlton.version} PREFIX=$out dirs runtime install-runtime
    runHook postBuild
  '';
  installPhase = ''
    runHook preInstall
    test -d $out/lib/mlton/targets/wasm32-wasi
    runHook postInstall
  '';
  dontFixup = true;
  passthru = {
    inherit
      cross
      gmp
      mlton
      wasiSdk
      ;
  };
}
