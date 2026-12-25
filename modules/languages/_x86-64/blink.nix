# Blink, an emulator of x86-64 processors that runs a program for Linux (github.com/jart/blink),
# built by Emscripten, for the x86-64 packages (modules/languages/x86-64.nix, docs/plan.md L50).
#
#   module    blink.js and blink.wasm: Blink without its own programs, called by
#             languages/x86-64/blink.c. Each run of a program is an instance of its own.
#   licenses  the licences of all that is in them
#
# config.h takes away what a frame has not or a program here may not have: the compiler of
# instructions (JIT), threads, other processes, sockets, the reader's files, the modes before 64
# bits. blink.patch mends instructions whose result differs from a processor's; docs/plan.md L50
# lists them.
#
# What is pinned and why: a commit of 2026, its newest, by its hash; it has had no release since
# 1.1.0 of 2023.
{ pkgs, lib }:
let
  revision = "5d4016be77e8b9284dbf0e73e46b07d3a0484624";

  src = pkgs.applyPatches {
    name = "blink";
    src = pkgs.fetchFromGitHub {
      owner = "jart";
      repo = "blink";
      rev = revision;
      hash = "sha256-DciEQTKns1VEm2dMW+bBsgGG8xBTpU7uQHljfU5lEgM=";
    };
    patches = [ ./blink.patch ];
    # No fuzz: a source that moved is an error.
    patchFlags = [
      "-p1"
      "-F0"
    ];
  };

  config = pkgs.writeText "config.h" ''
    #ifndef BLINK_CONFIG_H_
    #define BLINK_CONFIG_H_
    ${lib.concatMapStringsSep "\n" (name: "#define DISABLE_${name}") [
      "ANCILLARY"
      "BACKTRACE"
      "BCD"
      "DISASSEMBLER"
      "FORK"
      "JIT"
      "METAL"
      "OVERLAYS"
      "ROM"
      "SOCKETS"
      "STRACE"
      "THREADS"
      "VFS"
    ]}
    ${lib.concatMapStringsSep "\n" (name: "#define HAVE_${name}") [
      "FMA"
      "FMAF"
      "GETENTROPY"
      "INT128"
      "MAP_ANONYMOUS"
      "MEMCCPY"
      "PREADV"
      "REALPATH"
      "STRCHRNUL"
      "STRUCT_TIMEZONE"
      "VASPRINTF"
      "WCWIDTH"
    ]}
    #endif
  '';

  # Blink's own programs, its BIOS (blink.c stands in for it), and what only they or another
  # configuration need. Some of these have other licences than the rest.
  leftOut = [
    "biosrom"
    "blink"
    "blinkenlights"
    "compress"
    "demangler"
    "fma"
    "getopt"
    "oneoff"
    "realpath"
  ];

  # A string that Blink prints about its build.
  text = name: value: "'-D${name}=\"${value}\"'";

  module = pkgs.runCommand "x86-64-blink" { nativeBuildInputs = [ pkgs.emscripten ]; } ''
    # Emscripten builds its C library into a cache on first use.
    export HOME=$TMPDIR EM_CACHE=$TMPDIR/em-cache
    mkdir -p $out objects source
    cp -r ${src}/blink source/
    chmod -R u+w source
    cp ${config} source/config.h
    # SUPPORT_LONGJMP=wasm: Blink leaves an instruction that fails with longjmp, which is a
    # WebAssembly exception here.
    compile() {
      emcc -c -O2 -DNDEBUG -sSUPPORT_LONGJMP=wasm -iquote source -D_FILE_OFFSET_BITS=64 -D_GNU_SOURCE \
        ${
          toString [
            (text "BLINK_UNAME_V" "#1")
            (text "BLINK_COMMITS" "1")
            (text "BLINK_GITSHA" "")
            (text "BUILD_TIMESTAMP" "")
            (text "BUILD_TOOLCHAIN" "")
            (text "BUILD_MODE" "rel")
            (text "CONFIG_ARGUMENTS" "")
          ]
        } "$@"
    }
    (cd source/blink; rm ${toString (map (name: "${name}.c") leftOut)})
    compile -Wall -Wextra -Werror -Wno-unused-parameter -Wno-dollar-in-identifier-extension \
      -o objects/driver.o ${../../../languages/x86-64/blink.c}
    for file in source/blink/*.c; do
      # As many at once as there are cores.
      while [ "$(jobs -r | wc -l)" -ge "$NIX_BUILD_CORES" ]; do wait -n; done
      compile -w -o objects/$(basename $file .c).o $file &
    done
    wait
    # MODULARIZE: a function that makes an instance. FORCE_FILESYSTEM: the files of a program, in
    # memory. MAXIMUM_MEMORY: what a program may use, with Blink's own. DYNAMIC_EXECUTION=0: no
    # `eval', which the frame does not allow.
    emcc -O2 -sSUPPORT_LONGJMP=wasm objects/*.o -o $out/blink.js \
      -sMODULARIZE=1 -sEXPORT_NAME=createBlink -sENVIRONMENT=worker,node \
      -sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=512MB -sSTACK_SIZE=1MB \
      -sINVOKE_RUN=0 -sEXIT_RUNTIME=0 -sDYNAMIC_EXECUTION=0 -sFORCE_FILESYSTEM=1 --no-entry \
      -sEXPORTED_FUNCTIONS=_malloc -sEXPORTED_RUNTIME_METHODS=FS,TTY,HEAPU8
  '';

  licenses = pkgs.runCommand "x86-64-blink-licenses" { } ''
    mkdir $out
    cp ${src}/LICENSE $out/blink.LICENSE.txt
    # The part that reads instructions comes from Intel's Xed.
    sed -n '1,/^╚/p' ${src}/blink/x86.c > $out/blink-xed.LICENSE.txt
    cp ${../../../LICENSE-APACHE} $out/blink-apache.LICENSE.txt
    emscripten=${pkgs.emscripten}/share/emscripten
    cp $emscripten/LICENSE $out/emscripten.LICENSE.txt
    cp ${(import ../_musl.nix { inherit pkgs; }).emscripten} $out/musl.LICENSE.txt
    cp $emscripten/system/lib/compiler-rt/LICENSE.TXT $out/compiler-rt.LICENSE.txt
  '';
in
{
  inherit licenses module;
  version = builtins.substring 0 7 revision;
}
