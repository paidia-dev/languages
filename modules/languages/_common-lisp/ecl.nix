# ECL as WebAssembly (docs/plan.md L59): the interpreter and compiler to bytecode, with ECL's own
# configuration for `wasm32-unknown-emscripten', compiled by nixpkgs' ECL of the same machine as
# upstream describes it (its INSTALL: a host's ECL writes the C that Emscripten compiles).
#
#   library   ECL, its number library (GMP) and its collector, as static libraries
#   module    ecl.js and ecl.wasm: those with languages/common-lisp/playground.c, linked; help.doc,
#             the documentation strings; and the notices
#
# What differs from upstream's build:
#   ecl.patch           errors in floating-point operations, the two `long-float' epsilons, and the
#                       code walker left out (its licence is not a free one)
#   -O2                 where upstream has -O0
#   wasm longjmp        WebAssembly's own exceptions for `longjmp', in place of JavaScript's; the
#                       collector then needs no C++ exceptions
#   the mark stack      the collector's list of what it has yet to look at begins with 262,144 places,
#                       not 4,096: thousands of objects on ECL's stack could fill it before it could
#                       grow, and the collector then ended the program
#   the passes          Emscripten's `--spill-pointers' keeps a value where the collector sees it
#                       only if it is in a local. `--flatten' puts every value in one, and the
#                       passes after it take out those too many. Without it a collection at the
#                       wrong moment lost values.
{
  lib,
  pkgs,
  root,
}:
let
  version = "26.5.5";
  url = "https://ecl.common-lisp.dev/static/files/release/ecl-${version}.tgz";

  # Emscripten builds its C library into a cache on first use.
  cache = ''
    export HOME=$TMPDIR EM_CACHE=$TMPDIR/em-cache
    cp -r ${pkgs.emscripten}/share/emscripten/cache $EM_CACHE
    chmod -R u+w $EM_CACHE
  '';

  spill = [ "--spill-pointers" ];
  fewLocals = [
    "--coalesce-locals"
    "--reorder-locals"
    "--vacuum"
  ];
  passes = [
    "--flatten"
    "--simplify-locals-nonesting"
  ]
  ++ fewLocals
  ++ spill
  # The fewer locals the interpreter's function has, the deeper a program can recurse.
  ++ [
    "--simplify-locals"
    "--merge-blocks"
    "--simplify-locals"
  ]
  ++ fewLocals
  # `--spill-pointers' finds the stack pointer by its name, which is not needed after it.
  ++ [ "--strip-debug" ];

  # The C functions that playground.c stands before: the interpreter's calls, the collector's clearing
  # of the stack, sleeping, and those of long doubles that the C library computes with doubles.
  wrapped = [
    "GC_clear_stack"
    "ecl_apply_from_stack_frame"
    "nanosleep"
    "powl"
    "cpowl"
  ]
  ++ map (name: name + "l") (
    [
      "exp"
      "log"
      "csqrt"
    ]
    ++ map (name: "c" + name) (
      [
        "exp"
        "log"
      ]
      ++ circular
      ++ map (name: "a" + name) circular
    )
    ++ hyperbolic
    ++ map (name: "a" + name) hyperbolic
  );
  hyperbolic = [
    "sinh"
    "cosh"
    "tanh"
  ];
  circular = hyperbolic ++ [
    "sin"
    "cos"
    "tan"
  ];

  library = pkgs.stdenv.mkDerivation {
    pname = "common-lisp-ecl-library";
    inherit version;
    src = pkgs.fetchurl {
      inherit url;
      hash = "sha256-oBpbzajFtz5Z3aNJT9E+X+xdtqodrXgsPMO7V/FjNDU=";
    };
    nativeBuildInputs = [
      pkgs.emscripten
      pkgs.texinfo
    ];
    patches = [ (root + "/ecl.patch") ];
    patchFlags = [
      "-p1"
      "-F0"
    ];
    postPatch = ''
      substituteInPlace src/configure --replace-fail \
        "-DECL_C_COMPATIBLE_VARIADIC_DISPATCH -O0" \
        "-DECL_C_COMPATIBLE_VARIADIC_DISPATCH -O2 -sSUPPORT_LONGJMP=wasm"
      substituteInPlace src/bdwgc/configure --replace-fail \
        ' -fexceptions"' ' -DINITIAL_MARK_STACK_SIZE=262144"'
    '';
    configurePhase = ''
      runHook preConfigure
      ${cache}
      export ECL_TO_RUN=${pkgs.ecl}/bin/ecl LDFLAGS=-sSUPPORT_LONGJMP=wasm
      emconfigure env HOST_CC=$(command -v cc) CC_FOR_BUILD=$(command -v cc) ./configure \
        --host=wasm32-unknown-emscripten --build=${pkgs.stdenv.buildPlatform.config} \
        --with-cross-config=$PWD/src/util/wasm32-unknown-emscripten.cross_config \
        --prefix=/ecl --disable-shared --with-tcp=no --with-cmp=no \
        --with-asdf=no --with-defsystem=no --with-rt=no --with-profile=no --enable-manual=no
      runHook postConfigure
    '';
    buildPhase = ''
      runHook preBuild
      emmake make -j$NIX_BUILD_CORES
      runHook postBuild
    '';
    installPhase = ''
      mkdir -p $out/lib $out/include
      cp build/lib{ecl,eclgc,eclgmp}.a $out/lib/
      cp -rL build/ecl $out/include/
      cp build/help.doc $out/

      mkdir $out/notices
      cp LICENSE $out/notices/ecl.LICENSE.txt
      cp COPYING $out/notices/ecl.COPYING.txt
      {
        echo "Parts of ECL that others wrote, with the notices their files hold."
        for file in loop defpackage format pprint cmuutil module; do
          printf '\n---- src/lsp/%s.lsp\n\n' $file
          sed -n '/^;/p;/^(/q' src/lsp/$file.lsp
        done
        printf '\n---- src/bdwgc\n\n'
        sed -n '/^## Copyright/,$p' src/bdwgc/README.md
      } > $out/notices/ecl.NOTICES.txt
    '';
    dontFixup = true;
  };
in
{
  inherit version library;

  module = pkgs.stdenvNoCC.mkDerivation {
    pname = "common-lisp-ecl";
    inherit version;
    nativeBuildInputs = [ pkgs.emscripten ];
    dontUnpack = true;
    dontFixup = true;
    buildPhase = ''
      ${cache}
      mkdir $out
      # The first line as ECL itself is compiled.
      emcc -DECL_C_COMPATIBLE_VARIADIC_DISPATCH -O2 -sSUPPORT_LONGJMP=wasm \
        ${root + "/playground.c"} -I${library}/include ${library}/lib/*.a -o $out/ecl.js \
        ${lib.concatMapStringsSep " " (name: "-Wl,--wrap=${name}") wrapped} \
        -sMODULARIZE=1 -sEXPORT_NAME=createEcl -sENVIRONMENT=worker,node \
        -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=32MB -sMAXIMUM_MEMORY=1GB -sSTACK_SIZE=16MB \
        -sINVOKE_RUN=0 -sEXIT_RUNTIME=0 -sDYNAMIC_EXECUTION=0 -sFILESYSTEM=1 \
        -sBINARYEN_EXTRA_PASSES=${lib.concatStringsSep "," passes} \
        -sEXPORTED_FUNCTIONS=_malloc,_APPLY_fixed,_APPLY \
        -sEXPORTED_RUNTIME_METHODS=ccall,FS,HEAPU8 --profiling-funcs
    '';
    installPhase = ''
      cp ${library}/help.doc $out/
      cp ${library}/notices/* $out/
      cp ${(import ../_musl.nix { inherit pkgs; }).emscripten} $out/musl.LICENSE.txt
      cp ${pkgs.emscripten}/share/emscripten/LICENSE $out/emscripten.LICENSE.txt
      # The LGPL-2.1, which it names, is ecl.COPYING.txt.
      tar xzOf ${library.src} ecl-${version}/src/gmp/README | sed '/USA\.$/q' > $out/gmp.LICENSE.txt
      grep -q '02110-1301, USA' $out/gmp.LICENSE.txt
      cp ${pkgs.spdx-license-list-data.text}/text/Unicode-3.0.txt $out/unicode.LICENSE.txt
      cp ${pkgs.emscripten}/share/emscripten/system/lib/compiler-rt/LICENSE.TXT $out/compiler-rt.LICENSE.txt
      cp ${./mersenne-twister.LICENSE} $out/mersenne-twister.LICENSE.txt
      # What the LGPL asks for beside the program: the source, and how to link it anew.
      cp ${
        (import ../_source.nix { inherit pkgs; }).file {
          module = "modules/languages/_common-lisp/ecl.nix";
          parts = [
            {
              name = "Embeddable Common Lisp ${version}, changed in December 2026, and in it the Boehm-Demers-Weiser collector and GMP 4.2.0, unchanged (help.doc and words.json hold its own documentation)";
              licence = "LGPL-2.1-or-later, a part LGPL-2.0-or-later, and what ecl.NOTICES.txt says";
              inherit url;
            }
          ];
          changes = [
            (root + "/ecl.patch")
            (root + "/playground.c")
          ];
        }
      } $out/ecl.SOURCE.txt
    '';
    # A package is static files: no path of the store is in them.
    __structuredAttrs = true;
    outputChecks.out.allowedReferences = [ ];
  };
}
