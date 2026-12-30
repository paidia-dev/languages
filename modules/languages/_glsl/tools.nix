# Khronos' two commands for shaders, built to WebAssembly for the GLSL package (modules/languages/glsl.nix,
# docs/plan.md L172):
#
#   glslang.{js,wasm}       glslang, the reference compiler of GLSL: it reads a shader and says what is wrong
#                           with it, and makes SPIR-V
#   spirv-cross.{js,wasm}   SPIRV-Cross, which writes SPIR-V as HLSL and as Metal's language
#   licences/               the licence of each
#
# Each is upstream's own CMake build under Emscripten, unpatched, at the version and source of nixpkgs. Its loader
# is a function (`createGlslang', `createSpirvCross') that languages/glsl/khronos.ts calls once for each run.
#
# Flags over the builds' own:
#   DYNAMIC_EXECUTION=0   no `eval' in the loader, which the sandbox frame's policy refuses
#   EXIT_RUNTIME=1        the end of `main' writes out what was printed
#   STACK_SIZE            4 MB: glslang's parser asks for more than Emscripten's 64 KiB
#   -fwasm-exceptions     SPIRV-Cross throws where it cannot go on, and its `main' says why
{
  lib,
  stdenvNoCC,
  cmake,
  emscripten,
  ninja,
  python3,
  glslang,
  spirv-cross,
}:
let
  link =
    name:
    lib.concatStringsSep " " [
      "-sMODULARIZE"
      "-sEXPORT_NAME=${name}"
      "-sENVIRONMENT=worker"
      "-sDYNAMIC_EXECUTION=0"
      "-sINVOKE_RUN=0"
      "-sEXIT_RUNTIME=1"
      "-sALLOW_MEMORY_GROWTH=1"
      "-sSTACK_SIZE=4MB"
      "-sEXPORTED_RUNTIME_METHODS=FS,callMain"
    ];
in
stdenvNoCC.mkDerivation {
  pname = "glsl-tools";
  inherit (glslang) version;
  dontUnpack = true;
  dontConfigure = true;
  dontFixup = true;
  nativeBuildInputs = [
    cmake
    emscripten
    ninja
    python3
  ];
  buildPhase = ''
    runHook preBuild
    # Emscripten builds its C library into a cache on first use.
    export HOME=$TMPDIR EM_CACHE=$TMPDIR/em-cache
    emcmake cmake -S ${glslang.src} -B glslang -G Ninja \
      -DCMAKE_BUILD_TYPE=Release \
      -DCMAKE_CXX_FLAGS_RELEASE="-Os -DNDEBUG" \
      -DCMAKE_EXE_LINKER_FLAGS="${link "createGlslang"}" \
      -DENABLE_HLSL=OFF -DENABLE_OPT=OFF -DGLSLANG_TESTS=OFF
    ninja -C glslang -j$NIX_BUILD_CORES glslang-standalone
    emcmake cmake -S ${spirv-cross.src} -B spirv-cross -G Ninja \
      -DCMAKE_BUILD_TYPE=Release \
      -DCMAKE_CXX_FLAGS="-fwasm-exceptions" \
      -DCMAKE_CXX_FLAGS_RELEASE="-Os -DNDEBUG" \
      -DCMAKE_EXE_LINKER_FLAGS="${link "createSpirvCross"}" \
      -DSPIRV_CROSS_ENABLE_TESTS=OFF
    ninja -C spirv-cross -j$NIX_BUILD_CORES spirv-cross
    runHook postBuild
  '';
  installPhase = ''
    runHook preInstall
    mkdir -p $out/licences
    find glslang spirv-cross -name '*.js' -o -name '*.wasm' | grep -v CMakeFiles
    cp glslang/StandAlone/glslang.{js,wasm} spirv-cross/spirv-cross.{js,wasm} $out/
    cp ${glslang.src}/LICENSE.txt $out/licences/glslang.LICENSE.txt
    cp ${spirv-cross.src}/LICENSE $out/licences/spirv-cross.LICENSE.txt
    runHook postInstall
  '';
}
