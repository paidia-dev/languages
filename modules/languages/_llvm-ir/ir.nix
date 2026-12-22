# The module of the LLVM IR package (modules/languages/llvm-ir.nix, docs/plan.md L48) that reads a
# text without compiling it: LLVM's own reader, verifier, lint and interpreter, for the editor and
# for the outputs that need no more. It is small beside clang (_cc/toolchain.nix), and built from
# the same patched source with the same flags.
#
#   libraries  LLVM's libraries for wasm32-wasip1: of the IR, its analyses, and of `llubi', the
#              interpreter that knows undefined behaviour
#   ir         ir.wasm: those with languages/llvm-ir/ir.cpp, which calls them
#   runtime    lp64.a: the C library's functions with the types they have on a 64-bit Linux, for
#              which most texts are written (languages/llvm-ir/runtime), linked with every program
#
# The first two are apart, so that an edit to ir.cpp does not rebuild LLVM.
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
      (root + "/layout.h")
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
    ${clang}/bin/clang++ --target=${target} ${compile} -std=c++20 -Oz -DNDEBUG -fno-rtti -fno-exceptions \
      -Wall -Wextra -Werror -Wno-unused-parameter \
      -isystem ${src}/llvm/include -isystem ${libraries}/include -isystem ${src}/llvm/tools/llubi/lib \
      ${sources}/ir.cpp \
      -mexec-model=reactor -fuse-ld=${host.lld}/bin/wasm-ld ${libraries}/lib/*.a -lwasi-emulated-mman \
      -Wl,--strip-all,--stack-first,-z,stack-size=8388608,--max-memory=1073741824 \
      -o $out/ir.wasm
  '';

  runtime = pkgs.runCommand "llvm-ir-runtime" { nativeBuildInputs = [ host.llvm ]; } ''
    mkdir $out
    ${clang}/bin/clang ${toolchain.forPrograms} -std=gnu23 -Wall -Wextra -Werror \
      -D_WASI_EMULATED_PROCESS_CLOCKS -c ${sources}/runtime/lp64.c -o lp64.o
    llvm-ar rc $out/lp64.a lp64.o
  '';
in
{
  inherit ir libraries runtime;
}
