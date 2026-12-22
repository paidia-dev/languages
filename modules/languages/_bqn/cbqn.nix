# CBQN (dzaima/CBQN) for the browser: its own Emscripten target, `make emcc-o3', with a patch.
#
#   cbqn.js, cbqn.wasm   the interpreter, with Emscripten's loader as the function `createCBQN'
#   reference            the sources the editor's help is read from (languages/bqn/reference.ts)
#
# The version is nixpkgs' `cbqn', and so are its two companions, which must match it: the compiler
# and runtime of BQN's own project as bytecode, and Singeli, which writes some of its C. The build
# program is itself in BQN: `make for-build' first compiles a native CBQN that runs it.
#
# entries.patch adds three functions to main.c: see its head. `vm_pstLive' is CBQN's own: the page
# asks it for the places of an error when the browser's stack runs out before CBQN's limit.
#
# Flags over the target's own:
#   SUPPORT_LONGJMP=wasm   BQN's errors are longjmps; WebAssembly's exceptions carry them without
#                          a detour through JavaScript (Lua's build does the same)
#   DYNAMIC_EXECUTION=0    no `eval' in the loader, which the sandbox frame's policy refuses
#   EXIT_RUNTIME=1         `•Exit' writes out what the program printed
#   STACK_SIZE             8 MB, so that the limit is the calls entries.patch counts
#   MAXIMUM_MEMORY         1 GB, then CBQN's "Out of memory"
{
  stdenv,
  callPackage,
  path,
  emscripten,
  cbqn,
}:
let
  sources = callPackage (path + "/pkgs/development/interpreters/bqn/cbqn/sources.nix") { };
  link = [
    "-O3"
    "--no-entry"
    "-sSUPPORT_LONGJMP=wasm"
    "-sEXPORTED_FUNCTIONS=_cbqn_runFile,_cbqn_checkFile,_cbqn_explainText,_vm_pstLive,_malloc,_free"
    "-sEXPORTED_RUNTIME_METHODS=HEAPU8,FS"
    "-sMODULARIZE"
    "-sEXPORT_NAME=createCBQN"
    "-sENVIRONMENT=worker"
    "-sDYNAMIC_EXECUTION=0"
    "-sEXIT_RUNTIME=1"
    "-sSTACK_SIZE=8MB"
    "-sMAXIMUM_MEMORY=1GB"
  ];
in
assert sources.cbqn.version == cbqn.version;
stdenv.mkDerivation {
  pname = "cbqn-wasm";
  inherit (sources.cbqn) version src;
  nativeBuildInputs = [ emscripten ];
  strictDeps = true;
  patches = [ ./entries.patch ];
  postPatch = ''
    sed -i '/^SHELL =/d' makefile build/makefile
    patchShebangs build/build
  '';
  dontConfigure = true;
  buildPhase = ''
    runHook preBuild
    export HOME=$TMPDIR EM_CACHE=$TMPDIR/em-cache
    cp -r ${emscripten}/share/emscripten/cache $EM_CACHE
    chmod -R u+w $EM_CACHE
    mkdir -p build/{singeliLocal,bytecodeLocal/gen} built
    cp -r ${sources.singeli.src}/* build/singeliLocal/
    cp -r ${sources.cbqn-bytecode.src}/* build/bytecodeLocal/
    chmod -R u+w build
    make for-build CC=cc j=$NIX_BUILD_CORES
    make emcc-o3 CC=emcc CXX=em++ OUTPUT=$PWD/built j=$NIX_BUILD_CORES \
      version=${sources.cbqn.version} notui=1 nogit=1 \
      CCFLAGS="-sSUPPORT_LONGJMP=wasm" LDFLAGS="${toString link}"
    runHook postBuild
  '';
  installPhase = ''
    runHook preInstall
    mkdir -p $out/licenses
    sed 's/BQN\.wasm/cbqn.wasm/g' built/BQN.js > $out/cbqn.js
    cp built/BQN.wasm $out/cbqn.wasm
    cp licenses/* $out/licenses/
    cp ${sources.singeli.src}/LICENSE $out/licenses/LICENSE-Singeli
    cp ${emscripten}/share/emscripten/system/lib/libc/musl/COPYRIGHT $out/licenses/LICENSE-musl
    cp ${emscripten}/share/emscripten/LICENSE $out/licenses/LICENSE-Emscripten
    runHook postInstall
  '';
  dontFixup = true;
}
