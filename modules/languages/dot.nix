# The Graphviz package (languages/dot, docs/plan.md L110): a graph in the DOT language, drawn by Graphviz
# itself as WebAssembly.
#
#   packages.dot            the package directory: manifest.json, the worker, the grammar, the examples
#                           and the licences
#   packages.dot-worker     server.js, the worker with Graphviz and the language service in it
#   checks.dot-conformance  the conformance kit: errors, hover, completion, every example
#   checks.dot-behaviour    each message of Graphviz at its place, the drawing's colours, the places of its
#                           parts, the layouts (languages/dot/behaviour.check.ts)
#
# One worker answers the editor and the drawing. @viz-js/viz is Graphviz built with Emscripten, with the
# WebAssembly as a string in its JavaScript, so the package has one file for both and the policy `wasm'.
# dot-language-support is the language service. To move one, change its version and hash here; for a new
# Graphviz take also its version, its hash and Expat's from `lib/provenance.json' of @viz-js/viz: `dot-worker'
# fails if they are others.
#
# Licences: Graphviz is EPL-2.0, unmodified. Its files name parts under others: Tim Dwyer's solver
# (CPL-1.0), an ellipse, a red-black tree and the Mersenne Twister (BSD-3-Clause), Random kit (MIT) and the
# parsers that Bison wrote. The colour schemes are ColorBrewer's: the text beside them is an older one, and
# their authors give them under Apache-2.0 (https://github.com/axismaps/colorbrewer). Expat is MIT, with
# SipHash (CC0-1.0). The JavaScript is MIT. Emscripten adds musl and LLVM's C++ library.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/dot;

  graphviz = {
    version = "16.1.3";
    url = "https://gitlab.com/api/v4/projects/4207231/packages/generic/graphviz-releases/16.1.3/graphviz-16.1.3.tar.gz";
    sha256 = "af5a548158ed0873eb9ab894a044de0d48ac98ba4d74ea951c7293e07914f298";
  };
  expat = {
    url = "https://github.com/libexpat/libexpat/releases/download/R_2_11_0/expat-2.11.0.tar.gz";
    sha256 = "b3e3fcbb629e4d357a9cc0af5b146b85959bcf1cefe87e529d2c0a9234be737f";
  };
  version = "Graphviz ${graphviz.version}";

  tarballs =
    pkgs:
    import ./_npm-tarballs.nix { inherit lib pkgs; } "dot" {
      "@viz-js/viz" = {
        version = "3.32.0";
        hash = "sha512-4x3oFIx35qrAi96E1/Z9+4oUEa5aUYvKrQALlRHVx7f7RxPtkOCEyI3XP/DfgPn1wDlvkgUDAb8PJHurDI2Dtw==";
      };
      dot-language-support = {
        version = "6.0.0";
        hash = "sha512-g89c8/ESSasxiLtLIOZPfZ4Z+oMbXnzxGhnR5CYlcBi01k4VHQZMtOsdqDENt5e9uJczRrnOUWdb63w7J0L/rg==";
      };
      vscode-languageserver-textdocument = {
        version = "1.0.16";
        hash = "sha512-qeNEuOi9a3qkqRf7Gfez2WL2VwlBTLCNekHBGO9kxPVUp9XuY15yfTJ9jwvOwKI0I2MhUUfZq95NSp+LK1CLQg==";
      };
      vscode-languageserver-types = {
        version = "3.18.6";
        hash = "sha512-DEDtik4YupS+nOg4JxqJ2H5ec/m4tTD9a5mGcBVGYkQKZQo1AIF3ZToiP8+A0kUzyhyqX5dMnPDEnhtmzts7GA==";
      };
    };

  outputs = [
    {
      id = "drawing";
      title = "Drawing";
      triggers = [
        "run"
        "change"
        "demand"
      ];
      kinds = [
        "image/svg+xml"
        "text/plain"
        "application/vnd.playground.diagnostics+json"
      ];
      options = [
        {
          id = "engine";
          title = "Layout";
          values = [
            {
              id = "dot";
              title = "dot: in layers";
            }
            {
              id = "neato";
              title = "neato: neighbours close together";
            }
            {
              id = "fdp";
              title = "fdp: like neato, groups kept together";
            }
            {
              id = "circo";
              title = "circo: in circles";
            }
            {
              id = "twopi";
              title = "twopi: in rings around one node";
            }
          ];
        }
      ];
      timeoutMs = 10000;
    }
  ];

  examples = [
    {
      name = "From source to program";
      file = "compile";
    }
    {
      name = "An automaton";
      file = "automaton";
    }
    {
      name = "Borders";
      file = "borders";
    }
    {
      name = "A search tree";
      file = "tree";
    }
    {
      name = "A web page's way";
      file = "request";
    }
    {
      name = "Mistakes";
      file = "mistakes";
      status = "error";
    }
  ];

  mkPackage =
    pkgs:
    let
      worker = self.packages.${pkgs.stdenv.hostPlatform.system}.dot-worker;
      libraries = (tarballs pkgs).directory;
      source = {
        name = "Graphviz (DOT)";
        description = "Graphs in the DOT language, drawn by Graphviz itself as WebAssembly in your browser, as you type. Choose the layout: dot, neato, fdp, circo or twopi. Errors and unknown colours, shapes and arrows are underlined, a node can be renamed in the whole graph, and each node in the drawing leads to its places in the text. Images from files are not drawn, and links in a graph cannot be followed.";
        inherit version outputs;
        readsSettings = true;
        aliases = [
          "graphviz"
          "gv"
        ];
        extensions = [
          ".gv"
          ".dot"
        ];
        grammar = {
          scopeName = "source.dot";
          path = "dot.tmLanguage.json";
        };
        editor = {
          comments = {
            line = "//";
            block = [
              "/*"
              "*/"
            ];
          };
          indentUnit = "  ";
        };
        workers = [
          {
            id = "server";
            serves = [
              "lsp"
              "outputs"
            ];
            variants = [
              {
                runtime = "wasm";
                entry = "server.js";
                files = [ "server.js" ];
                policy = "wasm";
              }
            ];
          }
        ];
        examples = map (
          { file, ... }@example:
          removeAttrs example [ "file" ]
          // {
            path = "examples/${file}.gv";
            expected.drawing = "examples/${file}.drawing";
          }
        ) examples;
        license = "(MIT OR Apache-2.0) AND EPL-2.0 AND CPL-1.0 AND MIT AND BSD-3-Clause AND Apache-2.0 AND CC0-1.0 AND (GPL-3.0-or-later WITH Bison-exception-2.2) AND Apache-2.0 WITH LLVM-exception AND SunPro AND BSD-2-Clause";
      };
      sourceFile = (import ./_source.nix { inherit pkgs; }).file {
        module = "modules/languages/dot.nix";
        parts = [
          {
            name = version;
            licence = "EPL-2.0, its solver of separation constraints CPL-1.0";
            inherit (graphviz) url;
          }
        ];
      };
      src =
        pkgs.runCommand "playground-dot-files"
          {
            nativeBuildInputs = [ pkgs.python3 ];
            graphviz = pkgs.fetchurl { inherit (graphviz) url sha256; };
            expat = pkgs.fetchurl { inherit (expat) url sha256; };
            viz = pkgs.fetchurl {
              name = "viz-js-license";
              url = "https://raw.githubusercontent.com/mdaines/viz-js/44397a8d60f027e6b1a2f59406424c6371f4bda9/LICENSE";
              hash = "sha256-8fuRv3y8tCsq9WlJ5PqQnhl51bV8KCbKus20tjFFdyA=";
            };
          }
          ''
            mkdir $out graphviz expat
            cp ${worker}/server.js ${root}/dot.tmLanguage.json $out/
            cp -r ${root}/examples $out/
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
            cp ${libraries}/dot-language-support/LICENSE $out/dot-language-support.LICENSE.txt
            cp ${libraries}/vscode-languageserver-types/License.txt $out/vscode-languageserver.LICENSE.txt
            cp ${(import ./_musl.nix { inherit pkgs; }).emscripten} $out/musl.LICENSE.txt
            cp ${pkgs.emscripten}/share/emscripten/system/lib/libcxx/LICENSE.TXT $out/libcxx.LICENSE.txt
            cp ${sourceFile} $out/dot.SOURCE.txt
          '';
    in
    cp.mkLanguage pkgs {
      id = "dot";
      inherit src source;
    };
in
{
  flake.engines.dot = cp.mkEngine "dot" (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      package = mkPackage pkgs;
    in
    {
      inherit (tarballs pkgs) toolchains;

      packages = {
        dot = package;
        dot-worker = config.npmTask {
          name = "dot-worker";
          files = [
            (lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".check.ts" f.name) root)
            ../../languages/areas.ts
            ../../languages/described.ts
            ../../languages/show.ts
          ];
          # A copy, so that the comments in the bundle name a path of the build, not of the store.
          script = ''
            cp -r --no-preserve=mode ${(tarballs pkgs).directory} libraries
            for sha256 in ${graphviz.sha256} ${expat.sha256}; do
              grep -q "\"$sha256\"" libraries/@viz-js/viz/lib/provenance.json ||
                { echo "@viz-js/viz is built from other sources than dot.nix names" >&2; exit 1; }
            done
            node languages/dot/build.ts "${version}" $PWD/libraries $TMPDIR/worker
          '';
          installPhase = "cp -r $TMPDIR/worker $out";
        };
      };

      checks = {
        dot-conformance = cp.checkLanguage pkgs package {
          invalid.text = "digraph { a -> }";
          diagnostic.text = "digraph { a -- b }";
          hover = {
            text = "digraph { a -> b [arrowhead=dot] }";
            line = 0;
            character = 20;
            contains = "Style of arrowhead at head end";
          };
          completion = {
            text = "digraph { a [shape=] }";
            line = 0;
            character = 19;
            label = "Msquare";
          };
        };
        dot-behaviour = config.npmTask {
          name = "dot-behaviour";
          full = true;
          files = [ (root + "/behaviour.check.ts") ];
          script = "node languages/dot/behaviour.check.ts ${package}";
        };
      };
    };
}
