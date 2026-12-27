# The toolchain of the C and C++ packages (modules/languages/cc.nix, docs/plan.md L34) and of LLVM
# IR's (llvm-ir.nix, L48): clang, lld, opt and clangd, which run in the browser, and the libraries a
# program is compiled against. None is a port of ours:
#
#   llvm     bin/llvm.wasm: clang, lld and opt in one program (LLVM's own multicall `llvm-driver')
#            for wasm32-wasip1, built from LLVM's newest release the way YoWASP builds it for its npm
#            package `@yowasp/clang': its one patch, fetched by commit, and its options
#            (codeberg.org/YoWASP/clang, build.sh). opt, LLVM's program for its passes, joins them by a
#            small patch (opt.patch), for LLVM IR alone: 0.16 MB of 63, since clang has the passes
#   clangd   bin/clangd.wasm: LLVM's language server, from the same source with the same options
#            and a patch of some twenty lines (clangd.patch), since LLVM builds it only with threads
#   sysroot  share/sysroot, share/resource: wasi-libc, libc++ (with C++ exceptions and without)
#            and compiler-rt's builtins, as the WASI SDK releases them
#            (github.com/WebAssembly/wasi-sdk), and clang's own headers
#   libc     the C library's functions that a small patch changes (libc.patch), compiled anew into
#            the SDK's archives
#   runtime  ubsan.o, library.a, start.o, std.o, std.compat.o: what every program is linked with
#            besides (languages/cc/runtime)
#   files    c.tar, cpp.tar: the headers and libraries the workers put into their file system, for
#            both languages and for C++ besides, without what no program here can use; and
#            modules.tar, the sources of libc++'s modules
#   modules  std.pcm, std.compat.pcm: libc++'s modules (`import std;'), compiled by `llvm' itself
#            (languages/cc/modules.ts)
#   licenses the licences of all that is in them
#
# `libc' and `runtime' are no port either: they say in words what would else end a program silently.
# Each is a derivation of its own, so that an edit to the workers never rebuilds LLVM. The compiler
# that builds it is nixpkgs' clang of the same major version.
{ pkgs, lib }:
let
  # LLVM's newest release, and YoWASP's patch for its major version.
  version = "23.1.8";
  major = lib.versions.major version;
  yowasp = pkgs.fetchpatch {
    name = "yowasp-llvm-${major}.patch";
    url = "https://codeberg.org/YoWASP/llvm-project/commit/9d5b70e2ddd086859d350135f7643da3dab5f35f.patch";
    hash = "sha256-Qx1Dyxf+eXi6qpmT1NdWaJvSoacpVBq8MUV/C/XY+Cw=";
  };
  # The newest WASI SDK whose C++ exceptions are LLVM 23's: 35 patches the compiler and the library
  # together, and its libunwind no longer has the function that LLVM 23 calls to catch one
  # (`_Unwind_CallPersonality'). LLVM's main branch has the change, so the SDK moves with LLVM 24.
  sdk = "34";

  host = pkgs.${"llvmPackages_${major}"};
  clang = host.clang-unwrapped;
  target = "wasm32-wasip1";
  # Only where a patch was made for: no fuzz.
  patchFlags = [
    "-p1"
    "-F0"
  ];

  tarball = pkgs.fetchurl {
    url = "https://github.com/llvm/llvm-project/releases/download/llvmorg-${version}/llvm-project-${version}.src.tar.xz";
    hash = "sha256-PCnj4/MbAd+Rb6u781kLsZAeboj5baoYkflyKjORZDM=";
  };

  src = pkgs.applyPatches {
    name = "llvm-project-${version}-wasi";
    src = pkgs.runCommand "llvm-project-${version}" { } ''
      mkdir $out
      tar xJf ${tarball} -C $out --strip-components=1 --no-wildcards-match-slash --anchored \
        --exclude='*/'{bolt,flang,flang-rt,libclc,lldb,mlir,offload,openmp,polly} \
        --exclude='*/*/'{test,unittests}
    '';
    patches = [ yowasp ];
    inherit patchFlags;
  };

  # The C library's source at the commit the SDK is built from (the sysroot's VERSION).
  wasi-libc = pkgs.fetchFromGitHub {
    owner = "WebAssembly";
    repo = "wasi-libc";
    rev = "2e6fb9d8ee0c";
    hash = "sha256-eEXLBbh5lNvvf8M846BaBliV9qYc+nvNeAgbWYFs3MA=";
  };

  release =
    name: hash:
    pkgs.fetchurl {
      url = "https://github.com/WebAssembly/wasi-sdk/releases/download/wasi-sdk-${sdk}/${name}-${sdk}.0.tar.gz";
      inherit hash;
    };
  sysroot = pkgs.runCommand "wasi-sysroot-${sdk}" { } ''
    root=$out/share/sysroot
    resource=$out/share/resource
    mkdir -p $root $resource/lib
    tar xzf ${release "wasi-sysroot" "sha256-nYE1RO7r44t7jyJE7Vkd5GttuBLG3Rolf/nw0qkFor4="} \
      -C $root --strip-components=1 --no-wildcards-match-slash --wildcards \
      '*/VERSION' '*/include/c++' '*/include/${target}' '*/lib/${target}' '*/share'
    tar xzf ${release "libclang_rt" "sha256-7uPmNNz3GqIrEzM5FiPPXJllpjfcQoonsahYwCbFh/E="} \
      -C $resource/lib --strip-components=1 --wildcards '*/wasm32-unknown-wasip1/*'
    cp -r ${lib.getLib clang}/lib/clang/${major}/include $resource/
  '';

  # What a build leaves out: every target but WebAssembly, every tool but clang and lld (`llvm' adds
  # opt, `clangd' takes its own).
  options = [
    "-GNinja"
    "-DCMAKE_BUILD_TYPE=MinSizeRel"
    "-DLLVM_TARGETS_TO_BUILD=WebAssembly"
    "-DLLVM_DEFAULT_TARGET_TRIPLE=${target}"
    "-DLLVM_ENABLE_PROJECTS=clang;lld"
    "-DLLVM_DISTRIBUTION_COMPONENTS=clang;lld"
    "-DLLVM_TOOL_LLVM_DRIVER_BUILD=ON"
    "-DLLVM_ENABLE_ASSERTIONS=OFF"
    "-DLLVM_ENABLE_BINDINGS=OFF"
    "-DLLVM_ENABLE_LIBEDIT=OFF"
    "-DLLVM_ENABLE_LIBXML2=OFF"
    "-DLLVM_ENABLE_ZLIB=OFF"
    "-DLLVM_ENABLE_ZSTD=OFF"
    "-DLLVM_INCLUDE_BENCHMARKS=OFF"
    "-DLLVM_INCLUDE_DOCS=OFF"
    "-DLLVM_INCLUDE_EXAMPLES=OFF"
    "-DLLVM_INCLUDE_TESTS=OFF"
    "-DLLVM_INCLUDE_UTILS=OFF"
    "-DCLANG_ENABLE_STATIC_ANALYZER=OFF"
    "-DCLANG_INCLUDE_DOCS=OFF"
    "-DCLANG_INCLUDE_TESTS=OFF"
    "-DCLANG_RESOURCE_DIR=/resource"
    "-DDEFAULT_SYSROOT=/sysroot"
  ];
  tools = [
    pkgs.cmake
    pkgs.ninja
    pkgs.python3
  ];

  # The code generators the build runs, for the machine that builds.
  tablegen = pkgs.runCommandCC "llvm-tablegen-${version}" { nativeBuildInputs = tools; } ''
    cmake -S ${src}/llvm -B build ${lib.escapeShellArgs options}
    cmake --build build -j$NIX_BUILD_CORES --target llvm-tblgen llvm-min-tblgen clang-tblgen
    mkdir -p $out/bin
    cp build/bin/*-tblgen $out/bin/
  '';

  # YoWASP's flags: link-time optimization drops what no thread, process or signal is there to
  # call; clang needs a deep stack, and memory without a bound of its own.
  compile = "--sysroot=${sysroot}/share/sysroot -resource-dir ${sysroot}/share/resource -mcpu=lime1 -D_WASI_EMULATED_MMAN -flto";
  link = "-lwasi-emulated-mman -Wl,--max-memory=4294967296 -Wl,-z,stack-size=8388608 -Wl,--stack-first -Wl,--strip-all";

  # Configures a build of LLVM for WebAssembly in `build'.
  configure = src: options: ''
    cmake -S ${src}/llvm -B build ${lib.escapeShellArgs options} \
      -DCMAKE_SYSTEM_NAME=WASI -DCMAKE_SYSTEM_VERSION=1 -DCMAKE_SYSTEM_PROCESSOR=wasm32 \
      -DCMAKE_{C,CXX,ASM}_COMPILER_TARGET=${target} \
      -DCMAKE_{C,ASM}_COMPILER=${clang}/bin/clang -DCMAKE_CXX_COMPILER=${clang}/bin/clang++ \
      -DCMAKE_AR=${host.llvm}/bin/llvm-ar -DCMAKE_RANLIB=${host.llvm}/bin/llvm-ranlib \
      -DCMAKE_{C,CXX}_FLAGS="${compile}" \
      -DCMAKE_EXE_LINKER_FLAGS="-fuse-ld=${host.lld}/bin/wasm-ld ${link}" \
      -DLLVM_NATIVE_TOOL_DIR=${tablegen}/bin \
      -DLLVM_ENABLE_PIC=OFF \
      -DLLVM_ENABLE_THREADS=OFF
  '';

  llvm = pkgs.runCommand "llvm-wasm-${version}" { nativeBuildInputs = tools; } ''
    ${
      configure (pkgs.applyPatches {
        name = "llvm-project-${version}-opt";
        inherit src;
        patches = [ ./opt.patch ];
        inherit patchFlags;
      }) (options ++ [ "-DLLVM_DISTRIBUTION_COMPONENTS=clang;lld;opt" ]) # A later option wins.
    }cmake --build build -j$NIX_BUILD_CORES --target llvm-driver clang-resource-headers
    mkdir -p $out/bin $out/share
    cp build/bin/llvm $out/bin/llvm.wasm
    cp -r $(dirname "$(find build -name stdarg.h)") $out/share/headers
  '';

  # clangd as a program of its own, without the parts nothing here uses: clang-tidy's checks, its
  # model for ranking completions, the tool for indexes.
  clangd = pkgs.runCommand "clangd-wasm-${version}" { nativeBuildInputs = tools; } ''
    ${
      configure
        (pkgs.applyPatches {
          name = "llvm-project-${version}-clangd";
          inherit src;
          patches = [ ./clangd.patch ];
          inherit patchFlags;
        })
        (
          options
          ++ [
            "-DLLVM_ENABLE_PROJECTS=clang;clang-tools-extra"
            "-DLLVM_DISTRIBUTION_COMPONENTS="
            "-DLLVM_TOOL_LLVM_DRIVER_BUILD=OFF"
            "-DCLANGD_BUILD_DEXP=OFF"
            "-DCLANGD_DECISION_FOREST=OFF"
            "-DCLANGD_TIDY_CHECKS=OFF"
            "-DCLANG_TIDY_ENABLE_QUERY_BASED_CUSTOM_CHECKS=OFF"
            "-DCLANG_TIDY_ENABLE_STATIC_ANALYZER=OFF"
          ]
        )
    }cmake --build build -j$NIX_BUILD_CORES --target clangd
    mkdir -p $out/bin
    cp build/bin/clangd $out/bin/clangd.wasm
  '';

  # What compiles for the programs: their processor, the SDK's headers.
  forPrograms = "--target=${target} --sysroot=${sysroot}/share/sysroot -resource-dir ${sysroot}/share/resource -mcpu=lime1 -O2";

  # The SDK prints and reads `long double' by an archive of its own; here every program can.
  libc =
    pkgs.runCommand "cc-libc"
      {
        nativeBuildInputs = [ host.llvm ];
        src = pkgs.applyPatches {
          name = "wasi-libc-playground";
          src = wasi-libc;
          patches = [ ./libc.patch ];
          inherit patchFlags;
        };
      }
      ''
        lib=${sysroot}/share/sysroot/lib/${target}
        musl=$src/libc-top-half/musl
        # As the C library's own CMakeLists.txt compiles them.
        flags=(${forPrograms} -std=gnu17 -w -DNDEBUG -fno-trapping-math -mthread-model single)
        top=(-I$musl/src/{include,internal} -I$musl/arch/{wasm32,generic}
          -I$src/libc-top-half/headers/private)
        mkdir long new
        ( cd long && llvm-ar x $lib/libc-printscan-long-double.a )
        for file in stdio/{vfprintf,vfscanf,vfwprintf,vfwscanf} internal/intscan; do
          ${clang}/bin/clang "''${flags[@]}" "''${top[@]}" -c $musl/src/$file.c \
            -o new/''${file#*/}.c.obj
        done
        ${clang}/bin/clang "''${flags[@]}" -I$src/dlmalloc/include -c $src/dlmalloc/src/dlmalloc.c \
          -o new/dlmalloc.c.obj
        ${clang}/bin/clang "''${flags[@]}" -c $src/libc-bottom-half/signal/signal.c -o signal.c.obj
        mkdir -p $out/{include,lib}
        cp $lib/lib{c,wasi-emulated-signal}.a $out/lib/
        chmod u+w $out/lib/*
        llvm-ar r $out/lib/libc.a long/{floatscan,strtod,wcstod}.c.obj new/*
        llvm-ar r $out/lib/libwasi-emulated-signal.a signal.c.obj
        cp $src/libc-bottom-half/headers/public/__header_inttypes.h $out/include/
      '';

  # As the workers compile C++ (languages/cc/toolchain.ts).
  runtime =
    pkgs.runCommand "cc-runtime"
      {
        nativeBuildInputs = [
          host.lld
          host.llvm
        ];
      }
      ''
        mkdir $out
        flags=(${forPrograms} -Wall -Wextra -Werror)
        cpp=(-std=c++26 -fwasm-exceptions -mllvm -wasm-use-legacy-eh=false)
        for name in ubsan main library abort; do
          ${clang}/bin/clang "''${flags[@]}" -std=gnu23 -D_WASI_EMULATED_SIGNAL \
            -c ${../../../languages/cc/runtime}/$name.c -o $name.o
        done
        cp ubsan.o $out/
        llvm-ar rc $out/library.a main.o library.o abort.o
        ${clang}/bin/clang++ "''${flags[@]}" "''${cpp[@]}" -c ${../../../languages/cc/runtime}/start.cpp -o $out/start.o
        # The standard library's modules hold no code but their initializers, which `import' calls.
        module=(-w -Wno-reserved-module-identifier -fmodule-file=std=std.pcm
          -D_WASI_EMULATED_{GETPID,MMAN,PROCESS_CLOCKS,SIGNAL})
        for name in std std.compat; do
          ${clang}/bin/clang++ "''${flags[@]}" "''${cpp[@]}" "''${module[@]}" \
            --precompile ${sysroot}/share/sysroot/share/libc++/v1/$name.cppm -o $name.pcm
          ${clang}/bin/clang++ "''${flags[@]}" "''${cpp[@]}" "''${module[@]}" -c $name.pcm -o $out/$name.o
        done
      '';

  files = pkgs.runCommand "cc-files" { nativeBuildInputs = [ host.llvm ]; } ''
    mkdir -p $out c/{sysroot/lib/${target},sysroot/lib/playground,resource/include} \
      cpp/{sysroot/{include/{c++/v1,${target}},lib/${target}/eh,lib/playground},resource}
    lib=${sysroot}/share/sysroot/lib/${target}
    cp -r ${sysroot}/share/sysroot/include c/sysroot/
    chmod -R u+w c
    rm -r c/sysroot/include/{c++,${target}/{eh,noeh}}
    cp $lib/{crt1-command.o,lib{m,setjmp,wasi-emulated-{getpid,mman,process-clocks}}.a} \
      ${libc}/lib/*.a c/sysroot/lib/${target}/
    cp ${libc}/include/* c/sysroot/include/${target}/
    chmod -R u+w c
    # Two functions with licences of their own that a program of today has no use for.
    llvm-ar d c/sysroot/lib/${target}/libc.a {crypt{,_r,_blowfish,_des,_md5,_sha256,_sha512},encrypt,fmtmsg}.c.obj
    rm c/sysroot/include/${target}/{crypt,fmtmsg}.h
    cp -r ${sysroot}/share/resource/lib c/resource/
    cp ${runtime}/{ubsan.o,library.a} c/sysroot/lib/playground/
    # clang's own headers that name no other processor.
    ( cd ${sysroot}/share/resource/include
      cp __std* __float* float.h inttypes.h iso646.h limits.h std*.h tgmath.h unwind.h varargs.h \
        wasm_simd128.h ''${NIX_BUILD_TOP}/c/resource/include/ )

    cp -r ${sysroot}/share/sysroot/include/${target}/eh cpp/sysroot/include/${target}/
    mkdir -p modules/sysroot
    cp -r ${sysroot}/share/sysroot/share modules/sysroot/
    chmod -R u+w cpp
    # The copy of libc++ that is frozen for C++03.
    rm -r cpp/sysroot/include/${target}/eh/c++/v1/__cxx03
    # clang looks for the libraries built with exceptions only beside this directory.
    touch cpp/sysroot/include/c++/v1/.keep
    cp $lib/eh/lib{c++,c++abi,unwind}.a cpp/sysroot/lib/${target}/eh/
    cp ${runtime}/{start,std,std.compat}.o cpp/sysroot/lib/playground/

    chmod -R u+w c cpp modules
    find c cpp -name '*.a' -exec llvm-strip --strip-debug {} +
    for part in c cpp modules; do
      tar cf $out/$part.tar -C $part --format=ustar --sort=name --mtime=@1 --owner=0 --group=0 \
        --numeric-owner --mode=u+w $(ls $part)
    done
  '';

  modules =
    let
      root = ../../../languages;
      scripts = lib.fileset.toSource {
        inherit root;
        fileset = lib.fileset.unions (
          map (name: root + "/${name}.ts") [
            "beside"
            "cc/beside"
            "cc/commands"
            "cc/modules"
            "cc/source"
            "cc/tar"
            "cc/toolchain"
            "wasi"
          ]
        );
      };
    in
    pkgs.runCommand "cc-modules-${version}" { nativeBuildInputs = [ pkgs.nodejs_26 ]; } ''
      node ${scripts}/cc/modules.ts $out ${llvm}/bin/llvm.wasm ${files}/{c,cpp,modules}.tar
    '';

  licenses = pkgs.runCommand "cc-licenses" { nativeBuildInputs = [ pkgs.python3 ]; } ''
    mkdir $out
    cp ${src}/LICENSE.TXT $out/llvm.LICENSE
    cp ${src}/llvm/lib/Support/COPYRIGHT.regex $out/llvm-regex.LICENSE
    cp ${src}/llvm/lib/Support/BLAKE3/LICENSE $out/llvm-blake3.LICENSE
    cp ${wasi-libc}/LICENSE $out/wasi-libc.LICENSE
    cp ${wasi-libc}/LICENSE-MIT $out/wasi-libc-mit.LICENSE
    cp ${wasi-libc}/LICENSE-APACHE-LLVM $out/wasi-libc-apache.LICENSE
    cp ${
      (import ../_musl.nix { inherit pkgs; }).from "${wasi-libc}/libc-top-half/musl"
    } $out/musl.LICENSE
    cp ${wasi-libc}/libc-bottom-half/cloudlibc/LICENSE $out/cloudlibc.LICENSE
    cp ${wasi-libc}/fts/musl-fts/COPYING $out/musl-fts.LICENSE
    # What only the sources say.
    python3 ${./notices.py} ${src} \
      llvm/lib/Support/{ConvertUTF,MD5,SHA1,UnicodeNameToCodepointGenerated,xxhash}.cpp \
      llvm/lib/Support/regstrlcpy.c libcxx/include/__format libcxx/src/{include,ryu} \
      > $out/llvm-sources.LICENSE
  '';
in
{
  inherit
    clang
    clangd
    compile
    configure
    files
    forPrograms
    host
    licenses
    link
    llvm
    modules
    options
    patchFlags
    runtime
    sdk
    src
    sysroot
    tablegen
    tarball
    target
    tools
    version
    yowasp
    ;
}
