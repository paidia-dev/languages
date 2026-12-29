# Graphviz as WebAssembly, which the packages `dot' and `dbml' draw with (languages/dot/graphviz.ts).
#
# @viz-js/viz is Graphviz built with Emscripten, with the WebAssembly as a string in its JavaScript. To move
# it, change its version and hash; the version of Graphviz, its hash and Expat's are in its
# `lib/provenance.json', and `dot-worker' fails if they are others than here.
#
# Licences: Graphviz is EPL-2.0, unmodified. Its files name parts under others: Tim Dwyer's solver
# (CPL-1.0), an ellipse, a red-black tree and the Mersenne Twister (BSD-3-Clause), Random kit (MIT) and the
# parsers that Bison wrote. The colour schemes are ColorBrewer's: the text beside them is an older one, and
# their authors give them under Apache-2.0 (https://github.com/axismaps/colorbrewer). Expat is MIT, with
# SipHash (CC0-1.0). The JavaScript is MIT. Emscripten adds musl and LLVM's C++ library.
rec {
  version = "16.1.3";
  url = "https://gitlab.com/api/v4/projects/4207231/packages/generic/graphviz-releases/${version}/graphviz-${version}.tar.gz";
  sha256 = "af5a548158ed0873eb9ab894a044de0d48ac98ba4d74ea951c7293e07914f298";
  expat = {
    url = "https://github.com/libexpat/libexpat/releases/download/R_2_11_0/expat-2.11.0.tar.gz";
    sha256 = "b3e3fcbb629e4d357a9cc0af5b146b85959bcf1cefe87e529d2c0a9234be737f";
  };

  # The npm package, for _npm-tarballs.nix.
  npm."@viz-js/viz" = {
    version = "3.32.0";
    hash = "sha512-4x3oFIx35qrAi96E1/Z9+4oUEa5aUYvKrQALlRHVx7f7RxPtkOCEyI3XP/DfgPn1wDlvkgUDAb8PJHurDI2Dtw==";
  };

  licence = "EPL-2.0 AND CPL-1.0 AND MIT AND BSD-3-Clause AND Apache-2.0 AND CC0-1.0 AND (GPL-3.0-or-later WITH Bison-exception-2.2) AND Apache-2.0 WITH LLVM-exception AND SunPro AND BSD-2-Clause";
  # For _source.nix.
  source = {
    name = "Graphviz ${version}";
    licence = "EPL-2.0, its solver of separation constraints CPL-1.0";
    inherit url;
  };

  # A directory with the text of each licence.
  notices =
    { pkgs }:
    pkgs.runCommand "graphviz-notices"
      {
        nativeBuildInputs = [ pkgs.python3 ];
        graphviz = pkgs.fetchurl { inherit url sha256; };
        expat = pkgs.fetchurl { inherit (expat) url sha256; };
        viz = pkgs.fetchurl {
          name = "viz-js-license";
          url = "https://raw.githubusercontent.com/mdaines/viz-js/44397a8d60f027e6b1a2f59406424c6371f4bda9/LICENSE";
          hash = "sha256-8fuRv3y8tCsq9WlJ5PqQnhl51bV8KCbKus20tjFFdyA=";
        };
      }
      ''
        mkdir $out graphviz expat
        tar xzf $graphviz --strip-components=1 -C graphviz
        tar xzf $expat --strip-components=1 -C expat
        {
          cat graphviz/COPYING
          printf '\nIn its source files, of the parts that are used here:\n\n'
          (
            cd graphviz
            python3 -I ${./_cc/notices.py} . lib/{cdt,cgraph,circogen,common,dotgen,fdpgen,gvc,label} \
              lib/{neatogen,ortho,osage,pack,patchwork,pathplan,rbtree,sfdpgen,sparse,twopigen} \
              lib/{util,vpsc,xdot} plugin/{core,dot_layout,neato_layout}
          )
          printf '\nBison, which wrote two of the parsers:\n\n'
          sed -n '/As a special exception/,/\*\//p' graphviz/lib/cgraph/grammar.c
          printf '\nThe red-black tree:\n'
          cat graphviz/lib/rbtree/LICENSE
          printf '\nThe colour schemes:\n\n'
          sed -n '/^#/!q; s/^# \{0,1\}//p' graphviz/lib/common/brewer_colors
          printf '\nTheir authors give the colour schemes under this licence now:\n\n'
          cat ${pkgs.spdx-license-list-data.text}/text/Apache-2.0.txt
          printf '\nThe solver of separation constraints:\n\n'
          cat graphviz/cpl1.0.txt
        } > $out/graphviz.LICENSE.txt
        grep -q 'Matsumoto' $out/graphviz.LICENSE.txt
        grep -q 'Maisonobe' $out/graphviz.LICENSE.txt
        grep -q 'Cynthia Brewer' $out/graphviz.LICENSE.txt
        grep -q 'parser skeleton' $out/graphviz.LICENSE.txt
        {
          cat expat/COPYING
          printf '\n'
          sed '/\*\//q' expat/lib/siphash.h
        } > $out/expat.LICENSE.txt
        cp $viz $out/viz-js.LICENSE.txt
        cp ${(import ./_musl.nix { inherit pkgs; }).emscripten} $out/musl.LICENSE.txt
        cp ${pkgs.emscripten}/share/emscripten/system/lib/libcxx/LICENSE.TXT $out/libcxx.LICENSE.txt
      '';
}
