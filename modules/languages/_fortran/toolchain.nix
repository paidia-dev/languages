# The toolchain of the Fortran package (../fortran.nix; docs/plan.md L54), which runs in the browser:
# LLVM's Fortran compiler, Flang, built for WASI from the source and in the way of the C package's clang
# (../_cc/toolchain.nix: the same release of LLVM, YoWASP's patch, options and C library).
#
#   libraries  the libraries of Flang, MLIR, LLVM and lld for the browser: the large build. webR's
#              patches make Flang compile for a processor of 32 bits (../_r/flang-wasm32.patch,
#              ../_r/flang-common.patch, from github.com/r-wasm/llvm-project), and flang.patch builds
#              Flang itself for one and mends the faults that its header lists
#   flang      flang.wasm: Flang's compiler and lld in one program (languages/fortran/compiler/driver.cpp),
#              with the checks that Flang has not (checks.cpp, a pass over its own form of a
#              program). An edit to either rebuilds only this
#   runtime    libflang_rt.a, support.o: Flang's runtime, with the functions for reals of 128 bits, and
#              what a program is linked with besides (languages/fortran/runtime/support.c)
#   library    library.tar: the runtime, the C library, and the modules Fortran has itself, which Flang
#              compiles (languages/fortran/modules.ts)
#   licenses   the licences of all that is in them: LLVM's covers Flang, its runtime and webR's patches;
#              openlibm's its functions of 128-bit reals
{ pkgs, lib }:
let
  cc = import ../_cc/toolchain.nix { inherit pkgs lib; };
  inherit (cc)
    clang
    compile
    configure
    forPrograms
    host
    link
    options
    patchFlags
    target
    tools
    version
    ;

  src = pkgs.applyPatches {
    name = "llvm-project-${version}-flang";
    src = pkgs.runCommand "llvm-project-${version}-with-flang" { } ''
      mkdir $out
      tar xJf ${cc.tarball} -C $out --strip-components=1 --no-wildcards-match-slash --anchored \
        --exclude='*/'{bolt,clang-tools-extra,compiler-rt,libclc,lldb,offload,openmp,polly} \
        --exclude='*/*/'{test,unittests}
    '';
    patches = [
      cc.yowasp
      ../_r/flang-wasm32.patch
      ../_r/flang-common.patch
      ./flang.patch
    ];
    inherit patchFlags;
  };

  libraries = pkgs.runCommand "flang-libraries-${version}" { nativeBuildInputs = tools; } ''
    ${
      configure src (
        options
        ++ [
          "-DLLVM_ENABLE_PROJECTS=clang;lld;mlir;flang"
          "-DLLVM_DISTRIBUTION_COMPONENTS="
          "-DLLVM_TOOL_LLVM_DRIVER_BUILD=OFF"
          "-DLLVM_ENABLE_PLUGINS=OFF"
          # Declared in WASI's headers, and nowhere defined.
          "-DHAVE_DLOPEN=OFF"
          "-DMLIR_ENABLE_EXECUTION_ENGINE=OFF"
          "-DMLIR_INCLUDE_TESTS=OFF"
          "-DMLIR_TABLEGEN=${host.tblgen}/bin/mlir-tblgen"
          "-DMLIR_LINALG_ODS_YAML_GEN=${host.mlir}/bin/mlir-linalg-ods-yaml-gen"
          "-DMLIR_IRDL_TO_CPP=${host.mlir}/bin/mlir-irdl-to-cpp"
          "-DFLANG_INCLUDE_DOCS=OFF"
          "-DFLANG_INCLUDE_TESTS=OFF"
          "-DFLANG_PLUGIN_SUPPORT=OFF"
        ]
      )
    }cmake --build build -j$NIX_BUILD_CORES --target flangFrontendTool lldWasm
    mkdir -p $out/include $out/lib
    cp build/lib/*.a $out/lib/
    for part in . tools/{clang,flang,mlir}; do
      cp -r --no-preserve=mode build/$part/include/. $out/include/
    done
  '';

  # Functions of 128-bit numbers that the C library has only with the digits of 64-bit ones: OpenBSD's,
  # as openlibm has them. Programs use them, and Flang, which computes constants by them.
  quad =
    pkgs.runCommand "openlibm-quad-${pkgs.openlibm.version}"
      {
        nativeBuildInputs = [ host.llvm ];
        inherit (pkgs.openlibm) src;
      }
      ''
        mkdir $out
        for name in isfinite isinf isnan signbit; do
          echo "int __''${name}l(long double x) { return __builtin_$name(x); }"
        done > classify.c
        for file in classify.c $src/src/{e_lgammal,polevll}.c \
          $src/src/s_c{atan,cosh,exp,sinh,sqrt,tanh}l.c \
          $src/ld128/{e_{acosh,cosh,exp,lgamma,log,log10,log2,pow,sinh,tgamma}l*,s_{asinh,erf,expm1,log1p,tanh}l}.c; do
          ${clang}/bin/clang ${forPrograms} -w -I$src/{include,src,ld128} \
            -D__BSD_VISIBLE=1 -DOPENLIBM_ONLY_THREAD_SAFE -c $file -o $(basename $file .c).o
        done
        llvm-ar rcs $out/libquad.a *.o
      '';

  # As LLVM's own build compiles and links a program. In its own failures Flang names the files of its
  # source, which must not follow it into a package.
  flang =
    pkgs.runCommand "flang-wasm-${version}"
      {
        nativeBuildInputs = [ pkgs.removeReferencesTo ];
        sources = ../../../languages/fortran/compiler;
      }
      ''
        includes=(-I${libraries}/include -I${src}/{llvm,clang,mlir,flang}/include)
        for file in $sources/{driver,checks}.cpp ${src}/flang/tools/flang-driver/fc1_main.cpp; do
          ${clang}/bin/clang++ --target=${target} ${compile} -Os -DNDEBUG -std=c++17 -fno-exceptions \
            -fno-rtti -w "''${includes[@]}" -c $file -o $(basename $file .cpp).o
        done
        mkdir $out
        ${clang}/bin/clang++ --target=${target} ${compile} -Os -fuse-ld=${host.lld}/bin/wasm-ld ${link} \
          *.o ${libraries}/lib/*.a ${quad}/libquad.a -o $out/flang.wasm
        remove-references-to -t ${src} $out/flang.wasm
      '';

  runtime =
    pkgs.runCommand "flang-runtime-${version}"
      {
        nativeBuildInputs = [ host.llvm ];
        support = ../../../languages/fortran/runtime/support.c;
      }
      ''
        mkdir include objects $out
        # What CMake would find out about the C library, a function that support.c has in its place, and
        # the user of a page.
        echo 'extern "C" int mkstemp(char *);' > include/config.h
        flags=(${forPrograms} -w -ffile-prefix-map=${src}/= -I$PWD/include -I${src}/{flang-rt,flang,libc}/include -I${src}/libc
          -I${src}/flang-rt/lib/{runtime,quadmath} -D_WASI_EMULATED_{GETPID,PROCESS_CLOCKS,SIGNAL}
          -DHAVE_STRERROR_R=0 -DHAVE_DECL_STRERROR_S=0 -DHAVE_LDBL_MANT_DIG_113=1 -DHAS_LIBM=1
          '-Dgetuid()=0' '-Dgetgid()=0' '-D_LIBCPP_VERBOSE_ABORT(...)=__builtin_trap()')
        # All but what is for a graphics card, starts a process, or writes code while a program runs.
        for file in $(ls ${src}/{flang-rt/lib/{runtime,quadmath},flang/lib/Decimal}/*.c{,pp} 2>/dev/null |
          grep -vE '/(execute|io-api-gpu|io-stmt-minimal|trampoline)\.cpp'); do
          case $file in *.cpp) cpp=(-std=c++20 -fno-exceptions -fno-rtti -include config.h) ;; *) cpp=() ;; esac
          while [ $(jobs -r | wc -l) -ge $NIX_BUILD_CORES ]; do wait -n; done
          ${clang}/bin/clang "''${flags[@]}" "''${cpp[@]}" -c $file \
            -o objects/$(basename $(dirname $file))-$(basename $file).o &
        done
        while [ $(jobs -r | wc -l) -gt 0 ]; do wait -n; done
        llvm-ar rcs $out/libflang_rt.a objects/*.o
        ${clang}/bin/clang ${forPrograms} -std=gnu23 -Wall -Wextra -Werror -c $support -o $out/support.o
      '';

  # The scripts that run Flang when the package is built, as the workers do.
  scripts = lib.fileset.toSource {
    root = ../../../languages;
    fileset = lib.fileset.unions [
      ../../../languages/cc/commands.ts
      ../../../languages/cc/source.ts
      ../../../languages/cc/tar.ts
      ../../../languages/cc/wasi.ts
      ../../../languages/fortran/compiler.ts
      ../../../languages/fortran/modules.ts
      ../../../languages/fortran/source.ts
      ../../../languages/pack.ts
    ];
  };

  library =
    pkgs.runCommand "fortran-library-${version}"
      {
        nativeBuildInputs = [
          host.llvm
          pkgs.nodejs_24
        ];
      }
      ''
        mkdir -p $out c all/{modules,lib}
        node ${scripts}/fortran/modules.ts all/modules ${flang}/flang.wasm ${src}
        tar xf ${cc.files}/c.tar -C c
        cp c/sysroot/lib/${target}/{crt1-command.o,lib{c,m,wasi-emulated-{getpid,process-clocks,signal}}.a} \
          c/resource/lib/wasm32-unknown-wasip1/libclang_rt.builtins.a ${runtime}/* ${quad}/* all/lib/
        chmod -R u+w all
        llvm-strip --strip-debug all/lib/*
        tar cf $out/library.tar -C all --format=ustar --sort=name --mtime=@1 --owner=0 --group=0 \
          --numeric-owner --mode=u+w lib modules
      '';
in
{
  inherit
    flang
    libraries
    quad
    library
    runtime
    src
    version
    ;
  licenses = pkgs.runCommand "fortran-licenses" { } ''
    mkdir $out
    cp ${cc.licenses}/* ${pkgs.openlibm.src}/LICENSE.md $out/
    mv $out/LICENSE.md $out/openlibm.LICENSE
  '';
}
