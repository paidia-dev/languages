# The Idris 2 compiler on Chez Scheme in WebAssembly, for the Idris 2 package
# (modules/languages/idris2.nix, docs/plan.md L58): one directory with chez.js, a classic script
# that defines `createChez', chez.wasm, petite.boot, scheme.boot, page.so, server.so, and the
# licences of what is in them.
#
# Idris compiles to Chez Scheme, itself too. Chez has a portable form of machine code, a bytecode,
# with an interpreter of it in C, which builds with Emscripten; and a tool that makes C of chosen
# bytecode, which then runs as WebAssembly.
#
#   compiler  nixpkgs' idris2-lsp with our main module (languages/idris2/server), as the Scheme
#             that Idris makes of it
#   source    Chez Scheme's release, built on this machine into its bytecode (`tpb32l': 32 bits,
#             little-endian): the boot files, the object files they are made of, and
#             `xpatch', which makes the native Chez a compiler for the bytecode
#   kernel    static libraries for WebAssembly: Chez's kernel with its zlib and LZ4, libffi (Chez
#             calls C with it) and Idris's C support; with `symbols.c', the table of the C
#             functions a program can call
#   parts     what runs on it (languages/idris2/pack.ss): petite.boot and scheme.boot, page.so and
#             server.so, and the C of the hot parts
#   wasm      chez.js and chez.wasm
#
# kernel.patch adds two calls the interpreter lacks. The addresses of functions begin at 4096
# (`--table-base'): the collector marks a moved object with the number 0x3E, and takes a function's
# address of that value for the mark.
{
  pkgs,
  # languages/idris2
  root,
}:
let
  inherit (pkgs) lib;
  inherit (pkgs) emscripten;
  native = "${pkgs.chez}/bin/scheme";
  idris = pkgs.idris2.unwrapped.src;
  server = pkgs.idris2Packages.idris2Lsp;
  lspLib = lib.findFirst (p: p.pname == "lsp-lib") null server.propagatedIdrisLibraries;

  compiler = server.overrideAttrs {
    name = "idris2-server.ss";
    postPatch = ''
      cp ${root + "/server/playground.ipkg"} playground.ipkg
      cp ${root + "/server/Playground.idr"} src/Playground.idr
      cat > src/Server/Generated.idr <<'EOF'
      module Server.Generated

      export
      idrisLSPVersion : ((Nat, Nat, Nat), String)
      idrisLSPVersion = ((0, 1, 0), "")
      EOF
    '';
    buildPhase = "idris2 --build playground.ipkg";
    installPhase = "cp build/exec/playground_app/playground.ss $out";
    dontFixup = true;
  };

  withEmscripten =
    name: attrs: script:
    pkgs.runCommand name ({ nativeBuildInputs = [ emscripten ]; } // attrs) ''
      export HOME=$TMPDIR EM_CACHE=$TMPDIR/em-cache
      ${script}
    '';

  source = pkgs.stdenv.mkDerivation {
    pname = "chez-scheme-bytecode";
    inherit (pkgs.chez) version src;
    patches = [ ./kernel.patch ];
    patchFlags = [
      "-p1"
      "-F0"
    ];
    dontFixup = true;
    configurePhase = ''
      ./configure --workarea=native --force --disable-x11 --disable-curses
      make bin/zuo
    '';
    buildPhase = ''
      bin/zuo native bootquick --xpatch --host-scheme ${native} tpb32l
    '';
    installPhase = ''
      mkdir -p $out/xc-tpb32l/s $out/boot $out/s
      cp -r boot/tpb32l $out/boot/
      cp xc-tpb32l/s/{xpatch,*.tpb32l} $out/xc-tpb32l/s/
      cp s/build.zuo $out/s/
      cp -r c zlib lz4 LICENSE NOTICE $out/
    '';
  };

  libffi = withEmscripten "libffi-wasm" { } ''
    tar xf ${pkgs.libffi.src}
    cd libffi-*
    CFLAGS=-O3 emconfigure ./configure --host=wasm32-unknown-linux --prefix=$out \
      --enable-static --disable-shared --disable-builddir --disable-multi-os-directory \
      --disable-raw-api --disable-docs --disable-dependency-tracking
    emmake make -j$NIX_BUILD_CORES install
    cp LICENSE $out/
  '';

  kernel = withEmscripten "chez-scheme-kernel-wasm" { inherit libffi; } ''
    mkdir -p $out/lib $out/include objects support
    cat > config.h <<'EOF'
    #define SCHEME_SCRIPT "scheme-script"
    #define WANT_BOOT_NAME
    #define DISABLE_CURSES
    #define DISABLE_X11
    #define DISABLE_ICONV
    #define ENABLE_LIBFFI
    EOF
    cp -r ${source}/zlib zlib && chmod -R u+w zlib && cp zlib/zconf.h.in zlib/zconf.h

    # The other files of c/ are included by these, or are for other systems.
    chez="statics segment alloc symbol intern gcwrapper gc-011 gc-par gc-ocd gc-oce number schsig io
      new-io print fasl vfasl stats foreign prim prim5 flushcache schlib thread expeditor scheme
      compress-io random ffi self-exe pb"
    zlib="adler32 crc32 deflate infback inffast inflate inftrees trees zutil compress uncompr
      gzclose gzlib gzread gzwrite"
    {
      for f in $chez; do echo ${source}/c/$f.c; done
      for f in $zlib; do echo zlib/$f.c; done
      for f in lz4 lz4frame lz4hc xxhash; do echo ${source}/lz4/lib/$f.c; done
    } | xargs -P $NIX_BUILD_CORES -I{} sh -c 'emcc -O3 -DPORTABLE_BYTECODE -DHAVE_UNISTD_H \
      -I. -Izlib -I${source}/boot/tpb32l -I${source}/c -I${source}/lz4/lib -I$libffi/include \
      -c {} -o objects/$(basename {} .c).o'
    emar rcs $out/lib/libkernel.a objects/*.o

    for f in ${idris}/support/c/*.c; do
      # A failed check of the library names its file.
      emcc -O2 -ffile-prefix-map=${idris}/= -I${idris}/support/c -c $f -o support/$(basename $f .c).o
    done
    emar rcs $out/lib/libidris2_support.a support/*.o

    # Every function of Idris's support but its own helpers, and those of C that Idris's libraries
    # or a short example call. WebAssembly needs their right types.
    $(em-config LLVM_ROOT)/llvm-nm --extern-only --format=posix $out/lib/libidris2_support.a \
      | sed -n 's/^\([a-z]\w*\) T .*/\1/p' | grep -vE '^(buf_|get)' > functions
    {
      echo '#include <ctype.h>'
      echo '#include <math.h>'
      echo '#include <stdio.h>'
      echo '#include <stdlib.h>'
      echo '#include <string.h>'
      echo '#include <time.h>'
      echo '#include <unistd.h>'
      for h in ${idris}/support/c/idris_*.h; do echo "#include \"$(basename $h)\""; done
      # In no header.
      echo 'int idris2_fileIsTTY(FILE *);'
      echo 'int idris2_getFileNo(FILE *);'
      echo 'int idris2_setenv(const char *, const char *, int);'
      echo 'int idris2_unsetenv(const char *);'
      echo 'int idris2_enableRawMode(void);'
      echo 'void idris2_resetRawMode(void);'
      echo 'void *idrnet_malloc(int);'
      echo 'void idrnet_free(void *);'
      echo 'int idrnet_get_recvfrom_port(void *);'
      echo 'extern void Sforeign_symbol(const char *, void *);'
      echo 'void support_symbols(void) {'
      for f in $(cat functions) \
        abs atan2 cos exp fflush fgetc free getchar getenv getpid isatty log malloc pow putchar puts \
        rand sin sqrt srand strerror strlen tan time tolower toupper; do
        echo "  Sforeign_symbol(\"$f\", (void *)$f);"
      done
      echo '}'
    } > $out/symbols.c
    cp ${idris}/support/c/*.h ${source}/boot/tpb32l/*.{h,inc} ${source}/c/*.h $libffi/include/*.h config.h $out/include/
  '';

  parts = pkgs.runCommand "idris2-chez-parts" { } ''
    ${native} --script ${root + "/pack.ss"} ${source} ${root + "/page.ss"} ${compiler} ${root + "/hot.txt"} $out
  '';

  wasm = withEmscripten "idris2-chez" { inherit kernel parts; } ''
    mkdir -p $out objects
    cp $parts/*.{boot,so} $out/
    cp ${source}/LICENSE $out/LICENSE.chez-scheme
    cp ${source}/NOTICE $out/NOTICE.chez-scheme
    cp ${source}/zlib/LICENSE $out/LICENSE.zlib
    cp ${source}/lz4/lib/LICENSE $out/LICENSE.lz4
    cp ${pkgs.chez.src}/nanopass/Copyright $out/LICENSE.nanopass
    cp ${libffi}/LICENSE $out/LICENSE.libffi
    cp ${emscripten}/share/emscripten/LICENSE $out/LICENSE.emscripten
    cp ${emscripten}/share/emscripten/system/lib/libc/musl/COPYRIGHT $out/LICENSE.musl
    cp ${idris}/LICENSE $out/LICENSE.idris2
    cp ${server.src}/LICENSE $out/LICENSE.idris2-lsp
    cp ${lspLib.src}/LICENSE $out/LICENSE.lsp-lib
    ls -S $parts/chunks/*.c | xargs -P $NIX_BUILD_CORES -I{} sh -c 'emcc -Os -DPORTABLE_BYTECODE \
      -I$kernel/include -c {} -o objects/$(basename {} .c).o'
    emcc -O2 -I$kernel/include ${root + "/chez.c"} $kernel/symbols.c objects/*.o \
      $kernel/lib/lib{kernel,idris2_support}.a ${libffi}/lib/libffi.a -o $out/chez.js \
      -sMODULARIZE=1 -sEXPORT_NAME=createChez -sENVIRONMENT=worker \
      -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=64MB -sMAXIMUM_MEMORY=1GB -sSTACK_SIZE=1MB \
      -Wl,--table-base=4096 -sDYNAMIC_EXECUTION=0 -sFORCE_FILESYSTEM=1 -sEXIT_RUNTIME=0 \
      --no-entry -sEXPORTED_RUNTIME_METHODS=FS,ccall,ENV
  '';
in
wasm
