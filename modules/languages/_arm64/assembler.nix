# The assembler of the ARM package (modules/languages/arm64.nix, docs/plan.md L51): LLVM's own, and
# its library that links what it assembled, as one WebAssembly module.
#
#   libraries  LLVM's libraries for wasm32-wasip1, of AArch64's assembler and of JITLink: from the
#              source nixpkgs builds its LLVM of, with the part for LLVM of YoWASP's patch, which
#              gives LLVM's support library a system without signals and processes
#              (codeberg.org/YoWASP/llvm-project). It touches nothing of the assembler. llvm.patch
#              does, in two places: it makes `mov' refuse a constant too large for 32 bits.
#   assembler  assembler.wasm: those with languages/arm64/assembler.cpp, which calls them
#   licenses   the licences of all that is in it
#
# The two are apart, so that an edit to assembler.cpp does not rebuild LLVM. The C library and
# libc++ are the WASI SDK's.
{ pkgs, lib }:
let
  host = pkgs.llvmPackages_23;
  inherit (host.llvm) version;
  major = lib.versions.major version;
  clang = host.clang-unwrapped;
  target = "wasm32-wasip1";
  sdk = "34";

  src = pkgs.applyPatches {
    name = "llvm-${version}-wasi";
    inherit (host.llvm) src;
    patches = [
      (pkgs.fetchpatch {
        name = "yowasp-llvm-${major}-support.patch";
        url = "https://codeberg.org/YoWASP/llvm-project/commit/9d5b70e2ddd086859d350135f7643da3dab5f35f.patch";
        includes = [ "llvm/*" ];
        hash = "sha256-MD5UJe9bsXc2MssFZD9apnq4djNBS4VQNNc+IYqvpoI=";
      })
    ];
    # With no fuzz: another version of LLVM shall not take it at another place.
    postPatch = "patch -p1 -F0 < ${./llvm.patch}";
  };

  release =
    name: hash:
    pkgs.fetchurl {
      url = "https://github.com/WebAssembly/wasi-sdk/releases/download/wasi-sdk-${sdk}/${name}-${sdk}.0.tar.gz";
      inherit hash;
    };
  sysroot = pkgs.runCommand "arm64-wasi-sysroot-${sdk}" { } ''
    mkdir -p $out/sysroot $out/resource/lib
    tar xzf ${release "wasi-sysroot" "sha256-nYE1RO7r44t7jyJE7Vkd5GttuBLG3Rolf/nw0qkFor4="} \
      -C $out/sysroot --strip-components=1 --no-wildcards-match-slash --wildcards \
      '*/include/c++' '*/include/${target}' '*/lib/${target}'
    tar xzf ${release "libclang_rt" "sha256-7uPmNNz3GqIrEzM5FiPPXJllpjfcQoonsahYwCbFh/E="} \
      -C $out/resource/lib --strip-components=1 --wildcards '*/wasm32-unknown-wasip1/*'
    cp -r ${lib.getLib clang}/lib/clang/${major}/include $out/resource/
  '';

  # Link-time optimization drops what the driver does not reach.
  compile = "--sysroot=${sysroot}/sysroot -resource-dir ${sysroot}/resource -mcpu=lime1 -D_WASI_EMULATED_MMAN -D_WASI_EMULATED_SIGNAL -flto";
  compilers = [
    "-DCMAKE_C_COMPILER=${clang}/bin/clang"
    "-DCMAKE_CXX_COMPILER=${clang}/bin/clang++"
    "-DCMAKE_ASM_COMPILER=${clang}/bin/clang"
    "-DCMAKE_AR=${host.llvm}/bin/llvm-ar"
    "-DCMAKE_RANLIB=${host.llvm}/bin/llvm-ranlib"
  ]
  ++
    lib.concatMap
      (l: [
        "-DCMAKE_${l}_COMPILER_TARGET=${target}"
        "-DCMAKE_${l}_FLAGS=${compile}"
      ])
      [
        "C"
        "CXX"
        "ASM"
      ];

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
        nativeBuildInputs = [
          pkgs.cmake
          pkgs.ninja
          pkgs.python3
        ];
      }
      ''
        cmake -S ${src}/llvm -B build -GNinja ${
          lib.escapeShellArgs (
            compilers
            ++ [
              "-DCMAKE_BUILD_TYPE=MinSizeRel"
              "-DCMAKE_SYSTEM_NAME=WASI"
              "-DCMAKE_SYSTEM_VERSION=1"
              "-DCMAKE_SYSTEM_PROCESSOR=wasm32"
              "-DCMAKE_EXE_LINKER_FLAGS=-fuse-ld=${host.lld}/bin/wasm-ld -lwasi-emulated-mman -lwasi-emulated-signal"
              # A library is built without those it is later linked with.
              "-DCMAKE_OPTIMIZE_DEPENDENCIES=ON"
              "-DLLVM_TARGETS_TO_BUILD=AArch64"
              "-DLLVM_DEFAULT_TARGET_TRIPLE=aarch64-none-elf"
              "-DLLVM_TABLEGEN=${host.tblgen}/bin/llvm-tblgen"
              "-DLLVM_ENABLE_PIC=OFF"
              "-DLLVM_ENABLE_THREADS=OFF"
              "-DLLVM_ENABLE_ASSERTIONS=OFF"
              "-DLLVM_ENABLE_BINDINGS=OFF"
              "-DLLVM_ENABLE_LIBEDIT=OFF"
              "-DLLVM_ENABLE_LIBXML2=OFF"
              "-DLLVM_ENABLE_ZLIB=OFF"
              "-DLLVM_ENABLE_ZSTD=OFF"
              "-DLLVM_TOOL_POLLY_BUILD=OFF"
              "-DLLVM_BUILD_TOOLS=OFF"
              "-DLLVM_INCLUDE_BENCHMARKS=OFF"
              "-DLLVM_INCLUDE_DOCS=OFF"
              "-DLLVM_INCLUDE_EXAMPLES=OFF"
              "-DLLVM_INCLUDE_TESTS=OFF"
              "-DLLVM_INCLUDE_UTILS=OFF"
            ]
          )
        }
        cmake --build build -j$NIX_BUILD_CORES --target ${toString (map (p: "LLVM${p}") parts)}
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
