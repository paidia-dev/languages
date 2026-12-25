# The in-browser GHC's root file system, as GHC's own packaging script
# (testsuite/tests/ghc-api-browser/playground001.sh) lays it out, then split
# into libraries (one file each) and a pack of the rest
# (languages/haskell/rootfs.ts), in two parts (the framework's docs/decisions/D70.md, "Haskell"): the
# compiler's files, which no package changes, and the Hackage packages' (their
# package entries, interface files, libraries and the package database's
# cache), which the worker lays over them. Two engines with different
# packages share every file of the first part, so a site that stores files by
# their content keeps one copy of the compiler's 50 MB. Output:
#
#   so/<name>.so                  the WebAssembly libraries of both parts
#   rootfs.json, rootfs.pack      the compiler's other files
#   packages.json, packages.pack  the packages' (empty without packages)
#
# The root the compiler's part is made from:
#
#   /tmp/libplayground.so   the driver, built here against the `ghc' package
#   /tmp/clib               libc, libc++ and libffi as shared objects
#   /tmp/hslib/lib          GHC's library directory and package database: the
#                           boot libraries' shared objects and `.dyn_hi'
#                           interface files
#
# Left out: what a playground never reads. Static libraries, `.hi' files of
# the static way, profiling and debug builds, documentation, the linker's own
# scripts, Cabal, haddock and haskeline (their package entries are removed
# too), and the interface files of the `ghc' package (only a program that
# imports `GHC.*' would read them; its shared library stays, the driver is
# linked against it).
{
  pkgs,
  toolchain,
  driver,
  split,
  hackage ? null,
}:
let
  libplayground =
    pkgs.runCommand "haskell-driver"
      {
        nativeBuildInputs = toolchain.nativeBuildInputs;
      }
      ''
        export HOME=$TMPDIR
        cp ${driver}/{Playground.hs,bound.c} .
        wasm32-wasi-ghc -v0 -package ghc -shared -dynamic \
          -no-keep-hi-files -no-keep-o-files -O2 \
          Playground.hs bound.c -o libplayground.so
        mkdir $out
        cp libplayground.so $out/
      '';

  # The compiler's files, unpacked.
  compilerRoot =
    pkgs.runCommand "haskell-root"
      {
        nativeBuildInputs = toolchain.nativeBuildInputs ++ [ pkgs.rsync ];
      }
      ''
        libdir=$(wasm32-wasi-ghc --print-libdir)
        ghcdir=$(basename $(echo "$libdir"/wasm32-wasi-ghc-*))
        root=$out
        mkdir -p $root/tmp/hslib

        rsync -a --chmod=u+w \
          --exclude='*.hi' --exclude='*.a' --exclude='*.p_hi' --exclude='*.p_dyn_hi' \
          --exclude='*_p-*.so' --exclude='*_debug*.so' --exclude='*.copy' \
          --exclude='/doc' --exclude='/html' --exclude='/latex' \
          --exclude='*.mjs' --exclude='*.js' --exclude='*.txt' \
          --exclude="/$ghcdir/ghc-[0-9]*" \
          --exclude='*Cabal*' --exclude='*haddock*' --exclude='*haskeline*' \
          $libdir/ $root/tmp/hslib/lib/
        chmod -R u+w $root

        mkdir $root/tmp/clib
        cp ${toolchain.wasiSdk}/share/wasi-sysroot/lib/wasm32-wasi/*.so $root/tmp/clib/
        rm -f $root/tmp/clib/libsetjmp.so $root/tmp/clib/libwasi-emulated-*.so
        cp ${libplayground}/libplayground.so $root/tmp/libplayground.so

        # `system-cxx-std-lib' names the C++ library's directory in the SDK.
        sed -i 's|[^ ]*/share/wasi-sysroot/lib/wasm32-wasi|/tmp/clib|' \
          $root/tmp/hslib/lib/package.conf.d/system-cxx-std-lib-*.conf
        # `unix' names libdl by itself, where GHC finds no directory for it: a warning in the first
        # program that loads it. The library's own shared object already asks for it.
        sed -i '/^extra-libraries: *dl$/d' $root/tmp/hslib/lib/package.conf.d/unix-*.conf
        if grep -l /nix/store $root/tmp/hslib/lib/package.conf.d/*.conf; then
          echo "a package entry names a store path" >&2
          exit 1
        fi

        wasm32-wasi-ghc-pkg --global-package-db=$root/tmp/hslib/lib/package.conf.d recache
      '';

  # What the Hackage packages add: their entries, libraries and interface
  # files, and the package database's cache, made again over the boot
  # libraries' entries and theirs, which replaces the compiler's own.
  packagesRoot =
    if hackage == null then
      pkgs.runCommand "haskell-packages-root" { } "mkdir $out"
    else
      pkgs.runCommand "haskell-packages-root" { nativeBuildInputs = toolchain.nativeBuildInputs; } ''
        ghcdir=$(basename $(echo "$(wasm32-wasi-ghc --print-libdir)"/wasm32-wasi-ghc-*))
        root=$out
        db=$root/tmp/hslib/lib/package.conf.d
        mkdir -p $db $root/tmp/hslib/lib/$ghcdir
        cp ${hackage}/conf/*.conf $db/
        cp ${hackage}/so/*.so $root/tmp/hslib/lib/$ghcdir/
        for unit in ${hackage}/units/*; do
          cp -r $unit $root/tmp/hslib/lib/$ghcdir/$(basename $unit)
        done
        chmod -R u+w $root
        # The cache covers every entry: the boot libraries' too, then only it is kept.
        mkdir $TMPDIR/db
        cp ${compilerRoot}/tmp/hslib/lib/package.conf.d/*.conf $TMPDIR/db/
        cp $db/*.conf $TMPDIR/db/
        wasm32-wasi-ghc-pkg --global-package-db=$TMPDIR/db recache
        cp $TMPDIR/db/package.cache $db/package.cache
      '';
in
pkgs.runCommand "haskell-rootfs" { nativeBuildInputs = [ pkgs.nodejs_24 ]; } ''
  mkdir $out
  node ${split} ${compilerRoot} $out rootfs
  node ${split} ${packagesRoot} $out packages
''
