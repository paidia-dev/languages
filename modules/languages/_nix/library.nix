# Nix's own evaluator compiled for WebAssembly from its release source, for the Nix package
# (modules/languages/nix.nix, docs/plan.md L44): libnixexpr, with the parts of the other libraries it
# needs, which languages/nix/evaluator/main.cc uses.
#
#   objects/      what is always linked
#   libnix.a      what is linked where it is needed, with OpenSSL's hashes and BLAKE3
#   include/      the headers, Nix's and those written here; `flags' names every directory
#   licences/     the licence of each part
#
# Which files. `sources' names every file of Nix that is compiled. What a page does not have (a
# store on a disk, builders, processes, Git, the network) is left out, and
# languages/nix/evaluator/standins.cc says so in its place. Nix's own Meson build is not used: it
# asks for libraries that only those parts need. The headers it would write (`config') are below.
#
# Patches, all small: libcxx.patch (LLVM's C++ library instead of GNU's), no-coroutines.patch
# (Boost's coroutines have no WebAssembly port) and deeper.patch (recursion past the engine's stack).
#
# No garbage collector: an evaluation is a worker of its own, whose memory goes with it. No -DNDEBUG:
# Nix refuses it. NIX_LOCAL_SYSTEM is what `builtins.currentSystem' says.
{ pkgs, nix }:
let
  inherit (pkgs) lib;
  headers = lib.mapAttrs (name: values: pkgs.writeText name ("#pragma once\n" + values)) {
    "nix/util/config.hh" = ''
      #define NIX_UBSAN_ENABLED 0
      #define NIX_ASAN_ENABLED 0
    '';
    "nix/store/config.hh" = ''
      #define NIX_LOCAL_SYSTEM "x86_64-linux"
      #define NIX_SUPPORT_ACL 0
      #define NIX_WITH_AWS_AUTH 0
    '';
    "nix/expr/config.hh" = ''
      #define NIX_USE_BOEHMGC 0
    '';
    "util-config-private.hh" = ''
      #define HAVE_POSIX_FALLOCATE 0
      #define HAVE_BINDAT 0
      #define HAVE_CONNECTAT 0
      #define HAVE_LIBCPUID 0
      #define SH_PROGRAM "/bin/sh"
    '';
    "util-unix-config-private.hh" = ''
      #define HAVE_DECL_AT_SYMLINK_NOFOLLOW 1
      #define HAVE_F_GETPATH 0
      #define HAVE_CLOSE_RANGE 0
      #define HAVE_CLOSEFROM 0
      #define HAVE_LUTIMES 1
      #define HAVE_PIPE2 0
      #define HAVE_STRSIGNAL 1
      #define HAVE_SYSCONF 1
      #define HAVE_UTIMENSAT 1
      #define HAVE_COPY_FILE_RANGE 0
    '';
    "store-config-private.hh" = ''
      #define PACKAGE_VERSION "${nix.version}"
      #define CAN_LINK_SYMLINK 0
      #define HAVE_POSIX_FALLOCATE 0
      #define HAVE_STATVFS 0
      #define HAVE_OPEN_TREE 0
      #define HAVE_MOVE_MOUNT 0
      #define HAVE_SECCOMP 0
      #define HAVE_EMBEDDED_SANDBOX_SHELL 0
      #define NIX_STORE_DIR "/nix/store"
      #define NIX_STATE_DIR "/nix/var/nix"
      #define NIX_LOG_DIR "/nix/var/log/nix"
      #define NIX_CONF_DIR "/etc/nix"
      #define LSOF "lsof"
      #define SSH_PROGRAM "ssh"
    '';
    "fetchers-config-private.hh" = ''
      #define GIT_PROGRAM "git"
      #define HG_PROGRAM "hg"
    '';
    "expr-config-private.hh" = ''
      #define HAVE_SYSCONF 1
      #define HAVE_TOML11_4 1
      #define HAVE_LIBCPUID 0
    '';
  };

  files =
    dir: names:
    map (name: "src/${dir}/${name}.cc") (lib.splitString " " (lib.concatStringsSep " " names));
  # Each of these registers builtins, fetchers or a store as the module starts, so all are linked,
  # needed or not. The names of the first three directories come from the shell below.
  whole = {
    libexpr = [ "eval-cache" ];
    libflake = [ ];
    libfetchers = [
      "cache"
      "git-lfs-fetch"
      "git-utils"
      # The version of libgit2, for `nix --version'.
      "register-library-versions"
    ];
  };
  sources =
    files "libmain" [ "common-args" ]
    ++ files "libstore" [
      "build-result content-address derivation-options derivations derived-path downstream-placeholder"
      "dummy-store globals local-fs-store make-content-addressed misc names nar-info outputs-query"
      "outputs-spec parsed-derivations path path-info path-references profiles realisation references"
      "store-api store-dir-config store-reference"
      "derivation/aterm derivation/full-inputs derivation/json derivation/masked derivation/output"
      "derivation/resolution"
    ]
    ++ files "libutil" [
      "archive args base-n base-nix-32 bump-memory-resource caching-source-accessor canon-path"
      "config-global configuration english environment-variables error executable-path exit"
      "experimental-features file-content-address file-descriptor file-system fs-sink git hash"
      "json-utils logging memory-source-accessor memory-source-accessor/json mounted-source-accessor"
      "os-canon-path os-filename pos-table position posix-source-accessor processes serialise"
      "signature/local-keys source-accessor source-path strings suggestions system-error terminal"
      "thread-pool union-source-accessor url users util xml-writer"
      "unix/current-process unix/environment-variables unix/file-descriptor unix/file-system"
      "unix/file-system-at unix/signals unix/users unix/xdg-dirs"
    ];
  boostUrl = [
    "ipv4_address"
    "ipv6_address"
    "parse_query"
    "pct_string_view"
    "detail/decode"
  ];
  openssl = [
    "md5/md5_dgst"
    "md5/md5_one"
    "sha/sha1dgst"
    "sha/sha1_one"
    "sha/sha256"
    "sha/sha512"
    "mem_clr"
  ];
  blake3 = [
    "blake3"
    "blake3_dispatch"
    "blake3_portable"
  ];

  # The libraries that are headers alone. An assertion names the file it is in: without the store's path.
  headerOnly = map (p: "${lib.getDev p}/include") [
    pkgs.boost
    pkgs.nlohmann_json
    pkgs.toml11
  ];
  # The headers of what Nix's own include, below the C library's.
  behind = map (p: "${lib.getDev p}/include") [
    pkgs.libblake3
    pkgs.openssl
    pkgs.libarchive
    pkgs.libsodium
    pkgs.brotli
    pkgs.zstd
    pkgs.curl
    pkgs.sqlite
    pkgs.libgit2
  ];
in
pkgs.stdenv.mkDerivation {
  pname = "nix-wasm-library";
  inherit (nix) version src;
  patches = [
    ./libcxx.patch
    ./no-coroutines.patch
    ./deeper.patch
  ];
  nativeBuildInputs = [
    pkgs.bison
    pkgs.emscripten
    pkgs.flex
    pkgs.perl
  ];
  dontConfigure = true;
  dontFixup = true;
  buildPhase = ''
    runHook preBuild
    # Emscripten builds its C library into a cache on first use.
    export HOME=$TMPDIR EM_CACHE=$TMPDIR/em-cache
    mkdir -p $out/include/nix/{expr,util,store} objects boost openssl
    ${lib.concatStrings (lib.mapAttrsToList (name: file: "cp ${file} $out/include/${name}\n") headers)}
    cp ${../../../languages/nix/evaluator/deeper.hh} $out/include/nix/expr/deeper.hh
    # GNU's <regex> in front of LLVM's.
    cp ${../../../languages/nix/evaluator/regex.hh} $out/include/regex
    mkdir $out/include/bits
    cp ${pkgs.gcc-unwrapped}/include/c++/${pkgs.gcc-unwrapped.version}/bits/regex*.{h,tcc} $out/include/bits/
    touch $out/include/bits/iterator_concepts.h
    for tree in src/lib{util,store,fetchers,expr,main,flake}/include src/lib{util,store}/unix/include; do
      cp -r --no-preserve=mode $tree/. $out/include/
    done
    bison -o $out/include/parser-tab.cc src/libexpr/parser.y -d
    (cd $out/include && flex -Cf --outfile lexer-tab.cc --header-file=lexer-tab.hh $OLDPWD/src/libexpr/lexer.l)
    mv $out/include/*-tab.cc .
    cat > $out/flags <<EOF
    -std=c++23 -fwasm-exceptions -sSUPPORT_LONGJMP=wasm -DBOOST_ASIO_DISABLE_THREADS -Wno-everything
    -I$out/include -ffile-prefix-map=$out/include=.
    ${lib.concatMapStringsSep "\n" (dir: "-isystem ${dir} -ffile-prefix-map=${dir}=.") headerOnly}
    ${lib.concatMapStringsSep "\n" (dir: "-idirafter ${dir}") behind}
    EOF

    # OpenSSL's hashes and BLAKE3's, in C.
    tar xf ${pkgs.openssl.src} -C openssl --strip-components=1
    (
      cd openssl
      CC=emcc AR=emar RANLIB=emranlib perl ./Configure linux-generic32 no-asm no-threads no-shared \
        no-dso no-engine no-sock no-tests no-ui-console no-apps no-async no-module no-legacy no-stdio
      make build_generated
      for file in ${toString openssl}; do
        emcc -O2 -Iinclude -I. -DOPENSSL_NO_ASM -c crypto/$file.c -o ../objects/openssl_''${file//\//_}.o
      done
    )
    for file in ${toString blake3}; do
      emcc -O2 -DBLAKE3_USE_NEON=0 -DBLAKE3_NO_SSE2 -DBLAKE3_NO_SSE41 -DBLAKE3_NO_AVX2 \
        -DBLAKE3_NO_AVX512 -ffile-prefix-map=${pkgs.libblake3.src}/= \
        -c ${pkgs.libblake3.src}/c/$file.c -o objects/$file.o
    done

    tar xf ${pkgs.boost.src} -C boost --strip-components=1 --wildcards '*/libs/url/src' '*/LICENSE_1_0.txt'
    printf '%s\n' ${toString sources} ${
      toString (map (f: "boost/libs/url/src/${f}.cpp") boostUrl)
    } > archived
    find ${toString (map (d: "src/${d}") (lib.attrNames whole))} -name '*.cc' -not -path '*/include/*' \
      ${
        toString (lib.concatLists (lib.mapAttrsToList (d: map (n: "-not -path 'src/${d}/${n}.cc'")) whole))
      } > linked
    printf '%s\n' parser-tab.cc lexer-tab.cc src/libstore/dummy-store.cc >> linked
    compile() {
      object=objects/$(tr / _ <<< "''${1%.*}").o
      em++ -c -O2 $(cat $out/flags) -Isrc/libutil -Isrc/libutil/widecharwidth -Isrc/libexpr "$1" -o $object
    }
    export -f compile
    # One first, which fills Emscripten's cache.
    compile parser-tab.cc
    sort -u archived linked | xargs -P $NIX_BUILD_CORES -I{} bash -euc 'compile {}'
    names() { sed 's/\.c[cp]*$//; s#/#_#g; s#.*#objects/&.o#' "$1"; }
    grep -vxFf linked archived > rest
    emar rcs $out/libnix.a $(names rest) objects/openssl_*.o objects/blake3*.o
    mkdir $out/objects
    cp $(names linked) $out/objects/
    runHook postBuild
  '';
  installPhase = ''
    runHook preInstall
    mkdir $out/licences
    cp COPYING $out/licences/nix.LICENSE
    cp src/libutil/widecharwidth/LICENSE $out/licences/widecharwidth.LICENSE
    cp openssl/LICENSE.txt $out/licences/openssl.LICENSE
    cp ${pkgs.libblake3.src}/LICENSE_A2 $out/licences/blake3.LICENSE
    cp boost/LICENSE_1_0.txt $out/licences/boost.LICENSE
    cp ${pkgs.nlohmann_json.src}/LICENSE.MIT $out/licences/nlohmann_json.LICENSE
    cp ${pkgs.toml11.src}/LICENSE $out/licences/toml11.LICENSE
    cat ${pkgs.spdx-license-list-data.text}/text/{GPL-3.0-or-later,GCC-exception-3.1}.txt \
      > $out/licences/libstdcxx.LICENSE
    runHook postInstall
  '';
}
