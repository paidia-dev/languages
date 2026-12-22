# The module of the LLVM IR package (modules/languages/llvm-ir.nix, docs/plan.md L48) that reads a
# text without compiling it: LLVM's own reader, verifier, lint and interpreter, for the editor and
# for the outputs that need no more. It is small beside clang (_cc/toolchain.nix), and built from
# the same patched source with the same flags.
#
#   libraries  LLVM's libraries for wasm32-wasip1: of the IR, its analyses, and of `llubi', the
#              interpreter that knows undefined behaviour
#   ir         ir.wasm: those with languages/llvm-ir/ir.cpp, which calls them, and one file of
#              `llubi' in its place with a small patch (llubi.patch)
#   library64  Emscripten's C library for programs whose pointers have 64 bits
#   runtime    what a program is linked with: program.a, for 32 bits, beside the C package's library;
#              wide.tar, for 64, with library64
#
# The libraries are apart, so that an edit here does not rebuild them.
{
  pkgs,
  lib,
  toolchain,
}:
let
  inherit (toolchain)
    clang
    compile
    host
    src
    target
    version
    ;

  root = ../../../languages/llvm-ir;
  sources = lib.fileset.toSource {
    inherit root;
    fileset = lib.fileset.unions [
      (root + "/ir.cpp")
      (root + "/runtime")
    ];
  };

  libraries = pkgs.runCommand "llvm-ir-wasm-${version}" { nativeBuildInputs = toolchain.tools; } ''
    ${
      toolchain.configure src (
        toolchain.options
        # A later option wins.
        ++ [
          "-DLLVM_ENABLE_PROJECTS="
          "-DLLVM_DISTRIBUTION_COMPONENTS="
          "-DLLVM_TOOL_LLVM_DRIVER_BUILD=OFF"
        ]
      )
    }cmake --build build -j$NIX_BUILD_CORES --target LLVMUBAwareInterpreter LLVMIRReader
    mkdir -p $out/lib
    cp build/lib/*.a $out/lib/
    cp -r build/include $out/
  '';

  ir = pkgs.runCommand "llvm-ir-reader-${version}" { } ''
    mkdir $out
    install -Dm644 ${src}/llvm/tools/llubi/lib/Library.cpp -t llvm/tools/llubi/lib
    patch -p1 -F0 < ${./llubi.patch}
    ${clang}/bin/clang++ --target=${target} ${compile} -std=c++20 -Oz -DNDEBUG -fno-rtti -fno-exceptions \
      -Wall -Wextra -Werror -Wno-unused-parameter \
      -isystem ${src}/llvm/include -isystem ${libraries}/include -isystem ${src}/llvm/tools/llubi/lib \
      -I${sources}/runtime ${sources}/ir.cpp llvm/tools/llubi/lib/Library.cpp \
      -mexec-model=reactor -fuse-ld=${host.lld}/bin/wasm-ld ${libraries}/lib/*.a -lwasi-emulated-mman \
      -Wl,--strip-all,--stack-first,-z,stack-size=8388608,--max-memory=1073741824 \
      -o $out/ir.wasm
  '';

  runtime =
    pkgs.runCommand "llvm-ir-runtime"
      {
        nativeBuildInputs = [
          host.llvm
          pkgs.emscripten
        ];
      }
      ''
        mkdir -p $out wide
        flags=(-std=gnu23 -Wall -Wextra -Werror -c ${sources}/runtime/program.c)
        ${clang}/bin/clang ${toolchain.forPrograms} "''${flags[@]}" -o program.o
        llvm-ar rc $out/program.a program.o

        export EM_CACHE=$TMPDIR/cache
        emcc -sMEMORY64=1 -O2 -isystem ${library64}/include "''${flags[@]}" -o program64.o
        llvm-ar rc wide/libprogram.a program64.o
        lib=${library64}/lib
        cp $lib/{crt1.o,libc.a} wide/
        chmod u+w wide/libc.a
        # Left out as in the C package (_cc/toolchain.nix): each has a licence of its own.
        llvm-ar d wide/libc.a {crypt{,_r,_blowfish,_des,_md5,_sha256,_sha512},encrypt,fmtmsg}.o
        cp $lib/libdlmalloc.a wide/libmalloc.a
        cp $lib/libclang_rt.builtins-*.a wide/libbuiltins.a
        cp $lib/libstandalonewasm-*.a wide/libstandalone.a
        chmod u+w wide/*
        llvm-strip --strip-debug wide/*.a
        tar cf $out/wide.tar --format=ustar --sort=name --mtime=@1 --owner=0 --group=0 \
          --numeric-owner --mode=u+w wide
      '';

  # Emscripten's C library (musl), dlmalloc and what they call, for wasm64: wasi-libc has no build
  # with pointers of 8 bytes. The standalone form asks the host only for functions of WASI.
  library64 =
    pkgs.runCommand "llvm-ir-library64-${pkgs.emscripten.version}"
      {
        nativeBuildInputs = [
          pkgs.emscripten
          pkgs.python3
        ];
      }
      ''
        export EM_CACHE=$TMPDIR/cache
        mkdir em
        cp -r ${pkgs.emscripten}/share/emscripten/{*.py,emscripten-version.txt,.emscripten,src,system,third_party,tools} em/
        chmod -R u+w em
        patch -d em -p1 -F0 < ${./library64.patch}
        # The error numbers of Linux, which a text compiled for it compares with.
        cp em/system/lib/libc/musl/arch/{generic,emscripten}/bits/errno.h
        python3 em/embuilder.py build --wasm64 crt1 libc libdlmalloc \
          libclang_rt.builtins-wasmsjlj libstandalonewasm-nocatch-memgrow-pure
        mkdir -p $out/lib
        cp -r $EM_CACHE/sysroot/lib/wasm64-emscripten/* $out/lib/
        cp -r $EM_CACHE/sysroot/include $out/
      '';
in
{
  inherit
    ir
    libraries
    library64
    runtime
    ;
}
