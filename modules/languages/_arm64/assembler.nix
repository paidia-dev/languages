# The assembler of the ARM package (modules/languages/arm64.nix, docs/plan.md L51): LLVM's own, and
# its library that links what it assembled, as one WebAssembly module.
#
#   libraries  LLVM's libraries for wasm32-wasip1, of AArch64's assembler and of JITLink: from the
#              source of the C package's clang, with its flags and its C library (_cc/toolchain.nix).
#              llvm.patch changes the assembler in two places: `mov' refuses a constant too large
#              for 32 bits.
#   assembler  assembler.wasm: those with languages/arm64/assembler.cpp, which calls them
#   licenses   the licences of all that is in it
#
# The two are apart, so that an edit to assembler.cpp does not rebuild LLVM.
{ pkgs, lib }:
let
  cc = import ../_cc/toolchain.nix { inherit pkgs lib; };
  inherit (cc)
    clang
    host
    target
    version
    ;

  src = pkgs.applyPatches {
    name = "llvm-${version}-arm64";
    inherit (cc) src patchFlags;
    patches = [ ./llvm.patch ];
  };

  compile = "${cc.compile} -D_WASI_EMULATED_SIGNAL";

  # Of LLVM's libraries, those assembler.cpp needs, in the order a linker reads them.
  parts = [
    "AArch64AsmParser"
    "AArch64Desc"
    "AArch64Info"
    "AArch64Utils"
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
    pkgs.runCommand "llvm-aarch64-asm-wasm-${version}"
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
              "-DLLVM_TARGETS_TO_BUILD=AArch64"
              "-DLLVM_DEFAULT_TARGET_TRIPLE=aarch64-none-elf"
            ]
          )
        }cmake --build build -j$NIX_BUILD_CORES --target ${toString (map (p: "LLVM${p}") parts)}
        mkdir -p $out/lib
        cp build/lib/*.a $out/lib/
        cp -r build/include $out/
      '';

  assembler = pkgs.runCommand "arm64-assembler-${version}" { } ''
    mkdir $out
    ${clang}/bin/clang++ --target=${target} ${compile} -std=c++20 -Oz -DNDEBUG -fno-rtti -fno-exceptions \
      -Wall -Wextra -Werror -Wno-unused-parameter \
      -isystem ${src}/llvm/include -isystem ${libraries}/include ${../../../languages/arm64/assembler.cpp} \
      -mexec-model=reactor -fuse-ld=${host.lld}/bin/wasm-ld -L${libraries}/lib \
      ${toString (map (p: "-lLLVM${p}") parts)} -lwasi-emulated-mman -lwasi-emulated-signal \
      -Wl,--strip-all,--stack-first,-z,stack-size=1048576,--max-memory=536870912,--wrap=malloc \
      -o $out/assembler.wasm
  '';

  # The C library's source at the commit the SDK is built from (the sysroot's VERSION).
  wasi-libc = pkgs.fetchFromGitHub {
    owner = "WebAssembly";
    repo = "wasi-libc";
    rev = "2e6fb9d8ee0c";
    hash = "sha256-eEXLBbh5lNvvf8M846BaBliV9qYc+nvNeAgbWYFs3MA=";
  };

  licenses = pkgs.runCommand "arm64-assembler-licenses" { } ''
    mkdir $out
    cp ${src}/llvm/LICENSE.TXT $out/llvm.LICENSE.txt
    # LLVM's own files with other terms, of those a link map shows in the module.
    sed -n '1,/^ \*\//p' ${src}/llvm/lib/Support/xxhash.cpp > $out/llvm-xxhash.LICENSE.txt
    sed -n '1,/^ \*\//p' ${src}/llvm/lib/Support/MD5.cpp > $out/llvm-md5.LICENSE.txt
    grep -q 'public domain' $out/llvm-md5.LICENSE.txt
    cp ${wasi-libc}/LICENSE $out/wasi-libc.LICENSE.txt
    cp ${wasi-libc}/LICENSE-MIT $out/wasi-libc-mit.LICENSE.txt
    cp ${wasi-libc}/LICENSE-APACHE-LLVM $out/wasi-libc-apache.LICENSE.txt
    cp ${
      (import ../_musl.nix { inherit pkgs; }).from "${wasi-libc}/libc-top-half/musl"
    } $out/musl.LICENSE.txt
    cp ${wasi-libc}/libc-bottom-half/cloudlibc/LICENSE $out/cloudlibc.LICENSE.txt
  '';
in
{
  inherit
    assembler
    libraries
    licenses
    version
    ;
}
