# LLVM's assembler for x86-64 and its library that links an object file, as WebAssembly modules, for
# the x86-64 packages (modules/languages/x86-64.nix, docs/plan.md L50).
#
#   libraries  LLVM's libraries for wasm32-wasip1, of the x86 assembler and of JITLink: from the
#              source of the C package's clang, with its flags and its C library (_cc/toolchain.nix)
#   assembler  assembler.wasm: those with languages/x86-64/assembler.cpp, which calls them: the
#              GNU syntax to an object file, and an object file to a program
#   linker     linker.wasm: the second half alone, for the objects NASM makes
#   licenses   the licences of all that is in them
#
# The libraries are apart, so that an edit to assembler.cpp does not rebuild LLVM.
{ pkgs, lib }:
let
  cc = import ../_cc/toolchain.nix { inherit pkgs lib; };
  inherit (cc)
    clang
    host
    src
    target
    version
    ;

  compile = "${cc.compile} -D_WASI_EMULATED_SIGNAL";

  # Of LLVM's libraries, those assembler.cpp needs, in the order a linker reads them.
  parts = [
    "X86AsmParser"
    "X86Desc"
    "X86Info"
    "JITLink"
    "OrcShared"
    "Object"
    "IRReader"
    "BitReader"
    "AsmParser"
    "Core"
    "Remarks"
    "BitstreamReader"
    "TextAPI"
    "MCDisassembler"
    "MCParser"
    "MC"
    "DebugInfoDWARFLowLevel"
    "CodeGenTypes"
    "Option"
    "BinaryFormat"
    "TargetParser"
    "Support"
    "Demangle"
  ];

  libraries =
    pkgs.runCommand "llvm-x86-asm-wasm-${version}"
      {
        nativeBuildInputs = cc.tools;
      }
      ''
        ${
          cc.configure src (
            cc.options
            # A later option wins.
            ++ [
              "-DLLVM_ENABLE_PROJECTS="
              "-DLLVM_DISTRIBUTION_COMPONENTS="
              "-DLLVM_TOOL_LLVM_DRIVER_BUILD=OFF"
              "-DLLVM_TARGETS_TO_BUILD=X86"
              "-DLLVM_DEFAULT_TARGET_TRIPLE=x86_64-linux-gnu"
            ]
          )
        }cmake --build build -j$NIX_BUILD_CORES --target ${toString (map (p: "LLVM${p}") parts)}
        mkdir -p $out/lib
        cp build/lib/*.a $out/lib/
        cp -r build/include $out/
      '';

  # Linked in the order a linker reads them.
  module =
    name: files: libs: options:
    pkgs.runCommand "x86-64-${name}-${version}" { } ''
      mkdir $out
      ${clang}/bin/clang++ --target=${target} ${compile} -std=c++20 -Oz -DNDEBUG -fno-rtti -fno-exceptions \
        -Wall -Wextra -Werror -Wno-unused-parameter \
        -isystem ${src}/llvm/include -isystem ${libraries}/include ${
          lib.concatMapStringsSep " " (file: "${sources}/${file}") files
        } \
        -mexec-model=reactor -fuse-ld=${host.lld}/bin/wasm-ld -L${libraries}/lib \
        ${toString (map (p: "-lLLVM${p}") libs)} -lwasi-emulated-mman -lwasi-emulated-signal \
        -Wl,--strip-all,--stack-first,-z,stack-size=1048576,--max-memory=536870912,-Map=$NIX_BUILD_TOP/map ${options} \
        -o $out/${name}.wasm
      # Of LLVM's files with other terms than its own, only xxHash is in the module (licenses);
      # assembler.cpp stands in for MD5, whose work is done in `body'.
      if grep -E 'llvm_reg(comp|exec)|ConvertUTF|MD5::body|SHA1|blake3|[Uu]nicode' $NIX_BUILD_TOP/map; then exit 1; fi
    '';
  sources = lib.fileset.toSource {
    root = ../../../languages/x86-64;
    fileset = lib.fileset.fileFilter (
      file: file.hasExt "cpp" || file.hasExt "h"
    ) ../../../languages/x86-64;
  };
  assembler = module "assembler" [
    "assembler.cpp"
    "link.cpp"
  ] parts "-Wl,--wrap=malloc";
  linker = module "linker" [
    "linker.cpp"
    "link.cpp"
  ] (lib.drop 3 parts) "";

  # The C library's source at the commit the SDK is built from (the sysroot's VERSION).
  wasi-libc = pkgs.fetchFromGitHub {
    owner = "WebAssembly";
    repo = "wasi-libc";
    rev = "2e6fb9d8ee0c";
    hash = "sha256-eEXLBbh5lNvvf8M846BaBliV9qYc+nvNeAgbWYFs3MA=";
  };

  licenses = pkgs.runCommand "x86-64-llvm-licenses" { } ''
    mkdir $out
    cp ${src}/llvm/LICENSE.TXT $out/llvm.LICENSE.txt
    sed -n '1,/^ \*\//p' ${src}/llvm/lib/Support/xxhash.cpp > $out/llvm-xxhash.LICENSE.txt
    cp ${wasi-libc}/LICENSE $out/wasi-libc.LICENSE.txt
    cp ${wasi-libc}/LICENSE-MIT $out/wasi-libc-mit.LICENSE.txt
    cp ${wasi-libc}/LICENSE-APACHE-LLVM $out/wasi-libc-apache.LICENSE.txt
    cp ${
      (import ../_musl.nix { inherit pkgs; }).from "${wasi-libc}/libc-top-half/musl"
    } $out/wasi-musl.LICENSE.txt
    cp ${wasi-libc}/libc-bottom-half/cloudlibc/LICENSE $out/cloudlibc.LICENSE.txt
  '';
in
{
  inherit
    assembler
    libraries
    licenses
    linker
    version
    ;
}
