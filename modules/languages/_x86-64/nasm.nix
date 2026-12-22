# NASM (nasm.us), built by Emscripten, for the x86-64 package (modules/languages/x86-64.nix,
# docs/plan.md L50).
#
#   module    nasm.js and nasm.wasm: NASM itself, whose `main' languages/x86-64/nasm.ts calls for
#             each text, in an instance of its own. It writes ELF for x86-64 alone.
#   licenses  the licences of all that is in them
#
# nasm.patch counts repetitions by `times' and the preprocessor's own lines against NASM's limit of
# lines, which then also ends `times 1000000000 nop' and nested `%rep's; it keeps all bits of the
# distance in an address, which NASM checks; and it lets a jump to a number go to that address.
#
# The source is nixpkgs'. What Emscripten adds is as in blink.nix.
{ pkgs }:
let
  inherit (pkgs.nasm) version;
  src = pkgs.applyPatches {
    name = "nasm-${version}";
    inherit (pkgs.nasm) src;
    patches = [ ./nasm.patch ];
    # No fuzz: a source that moved is an error.
    patchFlags = [
      "-p1"
      "-F0"
    ];
  };

  module =
    pkgs.runCommand "x86-64-nasm-${version}"
      {
        nativeBuildInputs = [
          pkgs.emscripten
          pkgs.perl
        ];
      }
      ''
        # Emscripten builds its C library into a cache on first use.
        export HOME=$TMPDIR EM_CACHE=$TMPDIR/em-cache
        cp -r ${src} source
        chmod -R u+w source
        cd source
        # `--disable-gc' concerns the linker's sections, not a collector.
        emconfigure ./configure --host=wasm32-unknown-emscripten --disable-gdb --disable-werror \
          --disable-largefile --disable-gc CFLAGS=-O2
        # OF_ONLY: no other output format. MODULARIZE: a function that makes an instance.
        # EXIT_RUNTIME: its files are written out when `main' ends. DYNAMIC_EXECUTION=0: no
        # `eval', which the frame does not allow.
        emmake make -j$NIX_BUILD_CORES nasm.js X=.js \
          EXTRA_CFLAGS="-g0 -DOF_ONLY -DOF_ELF64 -DOF_DEFAULT=of_elf64" \
          EXTRA_LDFLAGS="-g0 -O2 -sMODULARIZE -sEXPORT_NAME=createNasm -sENVIRONMENT=worker,node \
            -sEXPORTED_RUNTIME_METHODS=FS,callMain -sINVOKE_RUN=0 -sEXIT_RUNTIME=1 \
            -sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=64MB -sSTACK_SIZE=1MB \
            -sFORCE_FILESYSTEM=1 -sDYNAMIC_EXECUTION=0 -Wl,-Map=map"
        # Its one file in the public domain is not in the module.
        if grep -i md5 map; then exit 1; fi
        mkdir $out
        cp nasm.js nasm.wasm $out/
      '';

  licenses = pkgs.runCommand "x86-64-nasm-licenses" { } ''
    mkdir $out
    cp ${src}/LICENSE $out/nasm.LICENSE.txt
    cp ${src}/zlib/LICENSE $out/nasm-zlib.LICENSE.txt
  '';
in
{
  inherit
    licenses
    module
    src
    version
    ;
}
