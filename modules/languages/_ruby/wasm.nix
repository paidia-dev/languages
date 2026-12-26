# Ruby for WASI (modules/languages/ruby.nix), as a directory:
#
#   ruby.wasm   CRuby with its extensions linked in and languages/ruby/playground.c as its main
#   lib/        the standard library as Ruby installs it (`lib/ruby/4.1.0`)
#   gems/<n>/   gems of Ruby's own distribution, as they are in its source, by name
#   licenses/   the licences of Ruby, TypeProf, minitest, libyaml and wasi-libc; licenses.nix adds
#               the other notices
#
# Whose build this is: WASI is a platform of CRuby itself (`wasm/` in its source: setjmp, fibers
# and the garbage collector's stack scan through Binaryen's Asyncify), and the configuration is
# that of ruby.wasm (github.com/ruby/ruby.wasm), the Ruby project's own distribution of it:
# static extensions, wasi-sdk, the same answers for the functions wasi-libc has not. Ruby's C
# source is unchanged but for two things: main.c, which CRuby keeps apart for embedding, and
# fibers.patch, without which the garbage collector frees what a waiting fiber still uses.
#
# What differs here from that recipe:
#
#   ac_cv_func_mmap=no       wasi-libc's `mmap` allocates and clears: Ruby would reserve 256 MiB
#   WASM_*_STACK_BUFFER_SIZE the buffers Asyncify saves the stack in; with 64 KiB (ruby.wasm has 24)
#                            a program ends at 100 nested `sort_by` blocks
#                            (languages/ruby/messages.ts)
#   --with-ext               what a program in a page can use: no zlib, openssl, sockets, objspace,
#                            coverage or pty. RBS's own extension and bigdecimal, gems with C
#                            code, are built as extensions of Ruby, as ruby.wasm does with gems.
#   enc/trans                the tables that convert East Asian encodings and phones' emoji to and
#                            from Unicode are left out, a quarter of the module: `encode` converts
#                            between UTF-8, UTF-16, UTF-32 and the single-byte encodings
#
# The compiler is wasi-sdk's, from ghc-wasm-meta (Koka's and Haskell's input), with this flake's
# nixpkgs. The release is ./ruby.nix's.
{
  inputs,
  lib,
  pkgs,
  root,
}:
let
  ruby = import ./ruby.nix { inherit pkgs; };
  wasi-sdk = pkgs.callPackage "${inputs.ghc-wasm-meta}/pkgs/wasi-sdk.nix" { };
  target = "--target=wasm32-wasi";
  # For its licences: the C library linked in is wasi-sdk's build of it.
  wasi-libc = pkgs.pkgsCross.wasi32.wasilibc.src;

  extensions = [
    "bigdecimal"
    "cgi/escape"
    "date"
    "digest"
    "digest/md5"
    "digest/sha1"
    "digest/sha2"
    "erb/escape"
    "etc"
    "json"
    "json/generator"
    "json/parser"
    "monitor"
    "psych"
    "rbconfig/sizeof"
    "rbs_extension"
    "stringio"
    "strscan"
  ];

  # The bundled gems the package takes files from (languages/ruby/library.ts).
  gems = [
    "abbrev"
    "base64"
    "benchmark"
    "csv"
    "getoptlong"
    "logger"
    "matrix"
    "minitest"
    "observer"
    "ostruct"
    "prime"
    "pstore"
    "rbs"
    "repl_type_completor"
    "tsort"
    "typeprof"
  ];
in
pkgs.stdenvNoCC.mkDerivation {
  pname = "ruby-wasm";
  inherit (ruby) version src;

  nativeBuildInputs = [
    pkgs.binaryen
    pkgs.gnumake
    # Ruby builds a few tools for the build machine.
    pkgs.stdenv.cc
  ];

  patches = [ ./fibers.patch ];
  # No fuzz: a new Ruby that moves these lines is to be read again.
  patchFlags = [
    "-p1"
    "-F0"
  ];

  dontPatchShebangs = true;
  dontFixup = true;
  # A language package refers to nothing in the store (the framework's `mkLanguage`): found here,
  # not after it.
  allowedReferences = [ ];

  postPatch = ''
    cp ${root + "/playground.c"} main.c

    # Two gems' extensions, moved to where Ruby builds its own.
    gem() { echo .bundle/gems/$1-[0-9]*; }
    cp -r $(gem bigdecimal)/ext/bigdecimal ext/
    cp -r $(gem bigdecimal)/lib ext/bigdecimal/
    mkdir ext/rbs_extension
    cp -r $(gem rbs)/ext/rbs_extension/*.[ch] $(gem rbs)/{src,include} ext/rbs_extension/
    cat > ext/rbs_extension/extconf.rb <<'EOF'
    require "mkmf"
    $INCFLAGS << " -I$(srcdir)/include"
    $VPATH << "$(srcdir)/src" << "$(srcdir)/src/util"
    $srcs = Dir.glob("#{$srcdir}/{,src/,src/util/}*.c")
    append_cflags ["-DNDEBUG"]
    create_makefile "rbs_extension"
    EOF
  '';

  configurePhase = ''
    runHook preConfigure
    sdk=${wasi-sdk}

    # libyaml, for psych: plain C, no configuration but its version.
    mkdir -p yaml/{include,lib,src}
    cp ${pkgs.libyaml.src}/include/yaml.h yaml/include/
    (
      cd yaml/src
      # Its asserts name their source file: `src/api.c`, not a store path.
      $sdk/bin/clang -O2 ${target} -I../include -ffile-prefix-map=${pkgs.libyaml.src}/= \
        -DYAML_VERSION_MAJOR=0 -DYAML_VERSION_MINOR=2 -DYAML_VERSION_PATCH=5 \
        '-DYAML_VERSION_STRING="0.2.5"' -c ${pkgs.libyaml.src}/src/*.c
      $sdk/bin/llvm-ar rcs ../lib/libyaml.a *.o
    )

    # Ruby's parser as a tool of the build, which Ruby's own rule makes with the compiler of this one.
    cc -O1 -I. -Iprism -o build-dump-ast tool/dump_ast.c $(ls prism/*.c | grep -v '/api_node\|/extension')

    ./configure \
      --host wasm32-unknown-wasi --build x86_64-pc-linux-gnu --prefix=/usr \
      --disable-install-doc \
      --with-baseruby=${ruby}/bin/ruby \
      --with-dump-ast=./build-dump-ast \
      --with-static-linked-ext \
      --with-ext=${lib.concatStringsSep "," extensions} \
      --with-libyaml-dir=$PWD/yaml \
      WASI_SDK_PATH=$sdk WASMOPT=${pkgs.binaryen}/bin/wasm-opt \
      CC="$sdk/bin/clang ${target}" LD="$sdk/bin/clang ${target}" \
      AR=$sdk/bin/llvm-ar RANLIB=$sdk/bin/llvm-ranlib \
      ac_cv_func_{fchmod,chmod,realpath,dlopen,mmap}=no \
      LDFLAGS="-Wl,-z,stack-size=16777216,--max-memory=1073741824" \
      XCFLAGS="-DWASM_SETJMP_STACK_BUFFER_SIZE=262144 -DWASM_FIBER_STACK_BUFFER_SIZE=65536 -DWASM_SCAN_STACK_BUFFER_SIZE=4194304" \
      optflags=-O2 debugflags=-g0 wasmoptflags=-O3
    # Not before: the configuration reads which files each of the list depends on.
    rm enc/trans/{big5,chinese,emoji*,gb18030,gbk,iso2022,japanese*,korean,utf8_mac}.{trans,c}
    runHook postConfigure
  '';

  buildPhase = ''
    runHook preBuild
    make -j$NIX_BUILD_CORES V=0
    runHook postBuild
  '';

  installPhase = ''
    runHook preInstall
    make install DESTDIR=$PWD/installed
    mkdir -p $out/{gems,licenses}
    cp installed/usr/bin/ruby $out/ruby.wasm
    cp -r installed/usr/lib/ruby/${ruby.version.libDir} $out/lib
    # `RbConfig`, from the directory of the platform.
    cp $out/lib/wasm32-wasi/rbconfig.rb $out/lib/
    # It records the build's tools: their names stay, their store paths go.
    find $out/lib -name rbconfig.rb -exec sed -i 's|/nix/store/[a-z0-9]\{32\}-||g' {} +
    for name in ${toString gems}; do
      cp -r .bundle/gems/$name-[0-9]* $out/gems/$name
    done
    # What Ruby's build left in a gem's source.
    rm $out/gems/rbs/exts.mk

    cp BSDL $out/licenses/ruby.LICENSE
    cp COPYING $out/licenses/ruby.COPYING
    cp LEGAL $out/licenses/ruby.LEGAL
    cp .bundle/gems/typeprof-[0-9]*/LICENSE $out/licenses/typeprof.LICENSE
    cp ${pkgs.libyaml.src}/License $out/licenses/libyaml.LICENSE
    cp ${wasi-libc}/LICENSE-MIT $out/licenses/wasi-libc.LICENSE-MIT
    cp ${wasi-libc}/LICENSE-APACHE-LLVM $out/licenses/wasi-libc.LICENSE-APACHE-LLVM
    sed -n '/^== LICENSE:/,$p' .bundle/gems/minitest-[0-9]*/README.rdoc > $out/licenses/minitest.LICENSE
    runHook postInstall
  '';

  meta.license = [
    lib.licenses.ruby
    lib.licenses.bsd2
    lib.licenses.mit
  ];
}
