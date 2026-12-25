# PHP built to WebAssembly from its release source, for the PHP package
# (modules/languages/php.nix, docs/plan.md L36).
#
#   version   PHP's release
#   src       the release's source tarball, pinned by php.net's hash
#   deps      the C libraries it links: GNU libiconv, libxml2 (with it), Oniguruma, SQLite
#   libphp    PHP's own objects (its embed library, libphp.a) and its headers
#   wasm      php.js (Emscripten's loader, a classic script that defines
#             `createPhp`) and php.wasm, with languages/php/playground.c linked
#             in
#   licences  the licences of all they hold
#
# The build is the one php.net makes for its manual, whose "Run code" button runs
# PHP in the reader's browser (github.com/php/web-php, public/js/php-web.wasm):
# PHP's configure and make under Emscripten, the static embed library, PHP's
# sources unpatched. The options are those its PHP 8.6.0 reports about itself:
#   --disable-all --without-pcre-jit --disable-fiber-asm --disable-cgi
#   --disable-phpdbg --with-libxml --enable-{simplexml,xml,xmlreader,xmlwriter,
#   dom,mbstring,tokenizer,calendar,ctype}
# To them come, from the recipe that build started from (github.com/soyuka/php-wasm),
# bcmath, filter, and PDO and sqlite3 with SQLite; and session and iconv, which PHP
# builds unless told not to (iconv with GNU libiconv). The interpreter allocates with
# the C library (`USE_ZEND_ALLOC=0`, engine.ts), as that recipe does, since Emscripten's
# `munmap` cannot give back a part of a mapping, which PHP's allocator asks for; and it
# counts what it allocates (`USE_TRACKED_ALLOC=1`), so that `memory_limit` holds.
#
# Link flags of this package's own: setjmp and longjmp as WebAssembly exceptions
# (a fatal error in PHP is a longjmp); no `eval` (`DYNAMIC_EXECUTION=0`), so the
# frame's policy is `wasm`; a C stack of 8 MiB, as on Linux; memory up to 512 MiB.
# Neither Asyncify nor JSPI, as a run gets its standard input whole. No threads.
# What PHP refers to and Emscripten has not (the context switch of a fiber, a
# few more) is in playground.c, so that the link fails when a release needs more.
{ pkgs }:
let
  version = "8.6.1";

  src = pkgs.fetchurl {
    url = "https://www.php.net/distributions/php-${version}.tar.xz";
    hash = "sha256-DxDhTmuocn25liPsY/cdtj9wV7tkVTttpbYzJnPLld0=";
  };

  # The amalgamation of the release the SQL package builds (sql.nix).
  sqliteSource = pkgs.fetchurl {
    url = "https://sqlite.org/2026/sqlite-amalgamation-3550000.zip";
    hash = "sha256-w0CGJhWUIOMJb/eIJWSHh+uS4+ElDsuuHqCWz+sf14I=";
  };

  inherit (pkgs) emscripten;

  # `MEMORY64=2`: compiled for a 64-bit machine (`long`, `size_t` and pointers of 8 bytes)
  # and then lowered by Binaryen to the 32-bit memory every engine has. PHP's integers
  # have 64 bits so, as on every common machine, on a kind of target PHP supports.
  # 64-bit integers alone, over a 32-bit `size_t`, compile too and are wrong without a
  # word: `number_format(15150, -2)` gives 0 (docs/plan.md L36).
  flags = "-O2 -sMEMORY64=2 -sSUPPORT_LONGJMP=wasm";

  # A static library built by `script` with Emscripten into $out (include/,
  # lib/), with its licence as $out/<name>.LICENSE.
  emLibrary =
    name: srcDrv: script:
    pkgs.stdenv.mkDerivation {
      name = "${name}-wasm";
      src = srcDrv;
      nativeBuildInputs = [
        emscripten
        pkgs.cmake
        pkgs.ninja
        pkgs.unzip
      ];
      dontConfigure = true;
      dontInstall = true;
      dontFixup = true;
      buildPhase = ''
        runHook preBuild
        export HOME=$TMPDIR EM_CACHE=$TMPDIR/em-cache CFLAGS="${flags}"
        ${script}
        runHook postBuild
      '';
    };

  # GNU's converters, and only the library (its program is under the GPL). The C library's own
  # write `*` for a character the target has not, and PHP hears nothing of it.
  libiconv = emLibrary "libiconv" pkgs.libiconvReal.src ''
    emconfigure ./configure --host=wasm64-unknown-emscripten --prefix=$out \
      --enable-static --disable-shared --disable-nls
    emmake make lib/localcharset.h
    emmake make -C lib -j$NIX_BUILD_CORES install-lib libdir=$out/lib includedir=$out/include
    install -Dm644 include/iconv.h.inst $out/include/iconv.h
    cp COPYING.LIB $out/libiconv.LICENSE
  '';

  libxml2 = emLibrary "libxml2" pkgs.libxml2.src ''
    emcmake cmake -B build -G Ninja -DCMAKE_BUILD_TYPE=Release \
      -DCMAKE_INSTALL_PREFIX=$out -DBUILD_SHARED_LIBS=OFF \
      -DLIBXML2_WITH_THREADS=OFF -DLIBXML2_WITH_PYTHON=OFF -DLIBXML2_WITH_MODULES=OFF \
      -DLIBXML2_WITH_PROGRAMS=OFF -DLIBXML2_WITH_TESTS=OFF -DLIBXML2_WITH_DOCS=OFF \
      -DLIBXML2_WITH_ZLIB=OFF -DIconv_IS_BUILT_IN=FALSE \
      -DIconv_INCLUDE_DIR=${libiconv}/include -DIconv_LIBRARY=${libiconv}/lib/libiconv.a
    ninja -C build -j$NIX_BUILD_CORES install
    cp Copyright $out/libxml2.LICENSE
  '';

  oniguruma = emLibrary "oniguruma" pkgs.oniguruma.src ''
    emcmake cmake -B build -G Ninja -DCMAKE_BUILD_TYPE=Release \
      -DCMAKE_INSTALL_PREFIX=$out -DBUILD_SHARED_LIBS=OFF -DBUILD_TEST=OFF
    ninja -C build -j$NIX_BUILD_CORES install
    cp COPYING $out/oniguruma.LICENSE
  '';

  sqlite = emLibrary "sqlite" sqliteSource ''
    emcc ${flags} -DSQLITE_THREADSAFE=0 -DSQLITE_OMIT_LOAD_EXTENSION \
      -DSQLITE_ENABLE_COLUMN_METADATA -DSQLITE_ENABLE_FTS5 -DSQLITE_ENABLE_MATH_FUNCTIONS \
      -c sqlite3.c -o sqlite3.o
    mkdir -p $out/lib $out/include
    emar rcs $out/lib/libsqlite3.a sqlite3.o
    cp sqlite3.h sqlite3ext.h $out/include/
    # The dedication and the blessing open the source.
    sed -n '/The author disclaims copyright/,/^\*\*\*\*/p' sqlite3.h \
      | sed -e '$d' -e 's/^\*\* \{0,1\}//' > $out/sqlite.LICENSE
    grep -q 'share freely' $out/sqlite.LICENSE
  '';

  deps = pkgs.symlinkJoin {
    name = "php-wasm-deps";
    paths = [
      libiconv
      libxml2
      oniguruma
      sqlite
    ];
  };

  libphp = pkgs.stdenv.mkDerivation {
    pname = "libphp-wasm";
    inherit version src;
    nativeBuildInputs = [
      emscripten
      # Unwrapped: nixpkgs' wrapper replaces PKG_CONFIG_PATH.
      pkgs.pkg-config-unwrapped
    ];
    dontFixup = true;
    configurePhase = ''
      runHook preConfigure
      export HOME=$TMPDIR EM_CACHE=$TMPDIR/em-cache CFLAGS="${flags}"
      # What phpinfo() names as the build system; by default the build machine and its kernel.
      export PHP_UNAME="Emscripten ${emscripten.version}"
      # `PHP_OS` is what `uname` alone prints: not the build machine's name either.
      mkdir uname
      printf '#!%s\n[ $# = 0 ] && echo Emscripten || exec %s "$@"\n' ${pkgs.runtimeShell} "$(command -v uname)" > uname/uname
      chmod +x uname/uname
      export PATH="$PWD/uname:$PATH"
      export LIBXML_CFLAGS=-I${deps}/include/libxml2 LIBXML_LIBS="-L${deps}/lib -lxml2"
      export ONIG_CFLAGS=-I${deps}/include ONIG_LIBS="-L${deps}/lib -lonig"
      export SQLITE_CFLAGS=-I${deps}/include SQLITE_LIBS="-L${deps}/lib -lsqlite3"
      emconfigure ./configure --host=wasm64-unknown-emscripten --prefix=/php \
        --enable-embed=static --disable-all --without-pcre-jit --disable-fiber-asm \
        --disable-cgi --disable-phpdbg --with-libxml --enable-simplexml --enable-xml \
        --enable-xmlreader --enable-xmlwriter --enable-dom --enable-mbstring \
        --enable-tokenizer --enable-calendar --enable-ctype \
        --enable-bcmath --enable-filter --enable-pdo --with-pdo-sqlite --with-sqlite3 \
        --enable-session --with-iconv=${deps}
      runHook postConfigure
    '';
    buildPhase = ''
      runHook preBuild
      emmake make -j$NIX_BUILD_CORES libphp.la
      runHook postBuild
    '';
    # The archive, the headers and the stubs (languages/php/stubs.ts).
    installPhase = ''
      mkdir -p $out/src
      cp .libs/libphp.a $out/
      find . \( -name '*.h' -o -name '*.stub.php' \) -exec cp --parents {} $out/src/ \;
    '';
  };

  wasm =
    pkgs.runCommand "php-wasm-${version}"
      {
        nativeBuildInputs = [
          emscripten
          pkgs.removeReferencesTo
        ];
      }
      ''
        export HOME=$TMPDIR EM_CACHE=$TMPDIR/em-cache
        mkdir $out
        s=${libphp}/src
        emcc ${flags} -D_GNU_SOURCE -I$s -I$s/main -I$s/Zend -I$s/TSRM ${../../../languages/php/playground.c} \
          ${libphp}/libphp.a -L${deps}/lib -lxml2 -lonig -lsqlite3 -liconv \
          -o $out/php.js \
          -sMODULARIZE=1 -sEXPORT_NAME=createPhp -sENVIRONMENT=worker \
          -sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=512MB -sSTACK_SIZE=8MB \
          -Wl,--wrap=setlocale \
          -sINVOKE_RUN=0 -sEXIT_RUNTIME=0 -sFORCE_FILESYSTEM=1 -sDYNAMIC_EXECUTION=0 \
          -sEXPORTED_FUNCTIONS=_pg_argument,_pg_run,_pg_lint,_pg_reports \
          -sEXPORTED_RUNTIME_METHODS=ccall,FS,ENV
        # phpinfo() shows the configure line, and libxml2 looks for a catalogue where it was built.
        remove-references-to -t ${deps} -t ${libxml2} -t ${libiconv} $out/php.wasm
      '';

  # The licences of what the module holds, each part's own; php.nix adds musl's.
  licences = pkgs.runCommand "php-licences-${version}" { nativeBuildInputs = [ pkgs.python3 ]; } ''
    mkdir $out src
    tar xJf ${src} -C src --strip-components=1
    cd src
    cp LICENSE $out/php.LICENSE
    # What PHP's sources take from others: as the release lists it, then the notices that
    # its list leaves out, from the files themselves (docs/plan.md L36 names the licences).
    {
      cat README.REDIST.BINS
      for f in \
        Zend/zend_{language_parser.c,simd.h,sort.c,strtod.c} TSRM/LICENSE \
        main/{php_glob.c,php_io.h,php_open_temporary_file.c,snprintf.c,strlcpy.c} \
        ext/calendar/gregor.c ext/hash/sha3/generic64lc/{brg_endian.h,KeccakP-1600-opt64.c} \
        ext/lexbor/lexbor/core/dtoa.c ext/mbstring/php_unicode.c \
        ext/opcache/zend_accelerator_util_funcs.c ext/standard/libavifinfo/PATENTS \
        ext/standard/php_crypt_r.c sapi/cli/{php_http_parser.c,ps_title.c}
      do
        printf '\n\n%s\n\n' "$f"
        case $f in
          *.[ch]) gawk -v RS='[*]/' '
            { sub(/.*\/[*]/, "") }
            /[Cc]opyright|public domain|BEER-WARE|special exception/ && (!/Modified BSD/ || /hereby granted/) { print; n++ }
            END { exit !n }' $f ;;
          *) cat $f ;;
        esac
      done
    } > $out/php-parts.LICENSE
    # The credits two of the licences ask for.
    grep -q 'software developed by the Apache Group' $out/php-parts.LICENSE
    grep -q 'software developed by the University of' $out/php-parts.LICENSE
    grep -q 'Bison parser skeleton' $out/php-parts.LICENSE
    cp ext/mbstring/libmbfl/LICENSE $out/libmbfl.LICENSE
    # Its licence, and its author, whom only the files name.
    {
      python3 -I ${../_cc/notices.py} ext/bcmath/libbcmath src
      cat ext/bcmath/libbcmath/LICENSE
    } > $out/libbcmath.LICENSE
    grep -q 'Philip A. Nelson' $out/libbcmath.LICENSE
    cp ext/date/lib/LICENSE.rst $out/timelib.LICENSE
    cp ext/lexbor/LICENSE $out/lexbor.LICENSE
    cp ext/uri/uriparser/COPYING.BSD-3-Clause $out/uriparser.LICENSE
    cp ext/standard/libavifinfo/LICENSE $out/libavifinfo.LICENSE
    cp ${deps}/*.LICENSE $out/
    # GNU libiconv's terms with its copyright, which only its files hold, and its source's place.
    {
      printf 'GNU libiconv %s, its library alone, unchanged. Source:\n%s\n\n' \
        ${pkgs.libiconvReal.version} \
        https://ftp.gnu.org/gnu/libiconv/libiconv-${pkgs.libiconvReal.version}.tar.gz
      tar -xOf ${pkgs.libiconvReal.src} --wildcards '*/lib/iconv.c' \
        | sed -n '2,/^ [*][/]/s/^ [*] \{0,1\}//p' | sed '$d'
      printf '\n'
      cat ${deps}/libiconv.LICENSE
    } > libiconv.LICENSE
    grep -q 'Copyright (C) .* Free Software Foundation' libiconv.LICENSE
    cp -f libiconv.LICENSE $out/
    cp ${emscripten}/share/emscripten/LICENSE $out/emscripten.LICENSE
    cp ${emscripten}/share/emscripten/system/lib/compiler-rt/LICENSE.TXT $out/compiler-rt.LICENSE
  '';
in
{
  inherit
    version
    src
    libiconv
    deps
    libphp
    licences
    wasm
    ;
}
