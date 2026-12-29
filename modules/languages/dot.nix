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
# One worker answers the editor and the drawing. Graphviz's WebAssembly is a string in the worker's file, so
# the package has one file for both and the policy `wasm'. Graphviz, its version and its licences are in
# _graphviz.nix. dot-language-support is the language service (MIT): to move it, change its version and hash
# here.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/dot;

  graphviz = import ./_graphviz.nix;
  version = graphviz.source.name;

  tarballs =
    pkgs:
    import ./_npm-tarballs.nix { inherit lib pkgs; } "dot" (
      graphviz.npm
      // {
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
      }
    );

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
      name = "Two words for tea";
      file = "tea";
    }
    {
      name = "Which tree is this leaf from?";
      file = "leaf";
    }
    {
      name = "The seven bridges";
      file = "bridges";
    }
    {
      name = "A song's way to your ear";
      file = "song";
    }
    {
      name = "Borders";
      file = "borders";
    }
    {
      name = "An automaton";
      file = "automaton";
    }
    {
      name = "From source to program";
      file = "compile";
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
        license = "(MIT OR Apache-2.0) AND ${graphviz.licence}";
      };
      sourceFile = (import ./_source.nix { inherit pkgs; }).file {
        module = "modules/languages/dot.nix";
        parts = [ graphviz.source ];
      };
      src = pkgs.runCommand "playground-dot-files" { } ''
        mkdir $out
        cp ${worker}/server.js ${root}/dot.tmLanguage.json ${graphviz.notices { inherit pkgs; }}/* $out/
        cp -r ${root}/examples $out/
        cp ${libraries}/dot-language-support/LICENSE $out/dot-language-support.LICENSE.txt
        cp ${libraries}/vscode-languageserver-types/License.txt $out/vscode-languageserver.LICENSE.txt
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
            for sha256 in ${graphviz.sha256} ${graphviz.expat.sha256}; do
              grep -q "\"$sha256\"" libraries/@viz-js/viz/lib/provenance.json ||
                { echo "@viz-js/viz is built from other sources than _graphviz.nix names" >&2; exit 1; }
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
