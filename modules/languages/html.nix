# The HTML and CSS language packages (languages/html; docs/plan.md L68): a page that is drawn as the
# reader types, or the rules for a page that a file beside them holds. The two share everything but
# their manifests, grammars and examples.
#
#   engines.html, engines.css     pkgs { }: a package directory built by `lib.mkLanguage'
#   packages.html, packages.css   those
#   packages.html-workers         the workers bundled, <id>.lsp.js and <id>.page.js, with the licences
#                                 of what is in them
#   packages.html-grammars        Shiki's grammars with their licence, CSS's rules inside HTML's
#   checks.<id>-conformance       the conformance kit: a diagnostic, hover, completion, a rename's
#                                 definition, a file beside the code, every example
#   checks.html-behaviour         both packages: the pages and trees that come out, no mistake in an
#                                 example, the editor's other requests, time and memory of many
#                                 pages, and that no description of the services' data and no
#                                 evaluated code is in a worker (languages/html/behaviour.check.ts)
#
# Two workers (the framework's docs/protocol.md §3):
#   lsp    vscode-html-languageservice and vscode-css-languageservice, the servers of VS Code; the
#          errors of parse5, of html-validate and of css-tree. Starts once the reader turns to the
#          editor.
#   page   `page', the text with the files beside it put in, which the host draws in a frame of its
#          own; for HTML also `tree', the tree a browser makes of it, by parse5.
#
# No script runs, in a worker or in the page, and nothing is loaded, so the policy is `plain'.
#
# What is pinned and why: the npm packages, by package-lock.json. Their data goes through
# languages/html/webdata.ts, which leaves MDN's descriptions out.
#
# Licences: the services, parse5, html-validate and css-tree are MIT; what comes with them is
# BSD-2-Clause, BSD-3-Clause, ISC and CC0-1.0 (<id>.NOTICE.txt). The grammars are MIT.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/html;
  locked = name: (lib.importJSON ../../package-lock.json).packages."node_modules/${name}".version;

  page = {
    id = "page";
    title = "Page";
    triggers = [
      "run"
      "change"
    ];
    kinds = [ "text/html" ];
    timeoutMs = 10000;
  };

  languages = {
    html = {
      name = "HTML";
      version = "parse5 ${locked "parse5"}";
      description = "HTML with its CSS, drawn as you type: a button, a card or a whole page, with its animations, transitions and what a rule does under the pointer. Mistakes are marked in plain words, and the tree shows what the browser made of the text: what it added, moved, closed or ignored. Scripts do not run, and nothing is loaded from the web.";
      aliases = [ "htm" ];
      extensions = [
        ".html"
        ".htm"
      ];
      scopeName = "text.html.basic";
      comments.block = [
        "<!--"
        "-->"
      ];
      outputs = [
        page
        {
          id = "tree";
          title = "Tree";
          triggers = [ "demand" ];
          kinds = [ "application/vnd.playground.tree+json" ];
          timeoutMs = 10000;
        }
      ];
      examples = [
        {
          name = "A house by day and by night";
          file = "night";
        }
        {
          name = "A card that turns over";
          file = "flip";
        }
        {
          name = "A button";
          file = "button";
        }
        {
          name = "A stylesheet beside the page";
          file = "letter";
          files."letter.css" = "letter.css";
        }
        {
          name = "A boat on the sea";
          file = "sea";
        }
        {
          name = "A page that follows its width";
          file = "width";
        }
        {
          name = "What the browser adds";
          file = "table";
          expected.tree = "examples/table.expected";
        }
      ];
    };
    css = {
      name = "CSS";
      version = "vscode-css-languageservice ${locked "vscode-css-languageservice"}";
      description = "CSS, and the page it is for, drawn as you type. The markup is the HTML file beside the rules, or without one a small page with a heading, a list, a form and a table. Mistakes are marked, also values that a property does not take.";
      aliases = [ ];
      extensions = [ ".css" ];
      scopeName = "source.css";
      comments.block = [
        "/*"
        "*/"
      ];
      outputs = [ page ];
      examples = [
        {
          name = "Three planets from a list";
          file = "planets";
        }
        {
          name = "A card that leans";
          file = "card";
          files."index.html" = "card.html";
        }
        {
          name = "A menu";
          file = "menu";
          files."index.html" = "menu.html";
        }
      ];
    };
  };

  mkPackage =
    id: pkgs:
    let
      language = languages.${id};
      inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) html-grammars html-workers;
      worker = name: serves: {
        id = name;
        inherit serves;
        variants = [
          {
            runtime = "js";
            entry = "${name}.js";
            files = [ "${name}.js" ];
            policy = "plain";
          }
        ];
      };
      source = {
        inherit (language)
          name
          version
          description
          aliases
          extensions
          outputs
          ;
        readsFiles = true;
        grammar = {
          inherit (language) scopeName;
          path = "${id}.tmLanguage.json";
        };
        editor = {
          inherit (language) comments;
          quotes = [
            "\""
            "'"
          ];
          indentUnit = "  ";
          # `font-size', `aria-label'
          wordChars = "-";
        };
        workers = [
          (worker "lsp" [ "lsp" ])
          (worker "page" [ "outputs" ])
        ];
        examples = map (
          e:
          {
            inherit (e) name;
            path = "examples/${e.file}.${id}";
          }
          // lib.optionalAttrs (e ? expected) { inherit (e) expected; }
          // lib.optionalAttrs (e ? files) {
            files = lib.mapAttrsToList (path: file: {
              inherit path;
              source = "examples/${file}";
            }) e.files;
          }
        ) language.examples;
        license =
          "(MIT OR Apache-2.0) AND MIT AND BSD-2-Clause AND BSD-3-Clause AND CC0-1.0"
          + lib.optionalString (id == "html") " AND ISC";
      };
      src = pkgs.runCommand "playground-${id}-files" { } ''
        mkdir -p $out/examples
        cp ${html-workers}/${id}.lsp.js $out/lsp.js
        cp ${html-workers}/${id}.page.js $out/page.js
        cp ${html-workers}/${id}.NOTICE.txt $out/
        cp ${html-grammars}/${id}.tmLanguage.json $out/
        cp ${
          (import ./_grammar-notice.nix { inherit pkgs; } (
            lib.unique [
              id
              "css"
            ]
          ))
        } $out/${id}.tmLanguage.LICENSE
        cp ${root}/examples/${id}/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs { inherit id src source; };
in
{
  flake.engines = lib.mapAttrs (id: _: cp.mkEngine id (pkgs: { }: mkPackage id pkgs)) languages;

  perSystem =
    { config, pkgs, ... }:
    let
      packages = lib.mapAttrs (id: _: mkPackage id pkgs) languages;
      sources = lib.fileset.fileFilter (
        f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name && !lib.hasSuffix ".check.ts" f.name
      ) root;
      configJson = pkgs.writeText "config.json" (
        builtins.toJSON (lib.mapAttrs (_: l: { inherit (l) version; }) languages)
      );
      beside = {
        name = "style.css";
        text = ".note { color: teal }\n";
      };
    in
    {
      toolchains.parse5 = {
        source = "npm:parse5";
        languages = [ "html" ];
        version = locked "parse5";
        tag = "*";
      };
      toolchains.css = {
        source = "npm:vscode-css-languageservice";
        version = locked "vscode-css-languageservice";
        tag = "*";
      };

      packages = packages // {
        html-workers = config.npmTask {
          name = "html-workers";
          files = [
            sources
            ../../languages/answers.ts
            ../../languages/text.ts
          ];
          script = "node languages/html/build.ts $TMPDIR/workers ${configJson}";
          installPhase = "cp -r $TMPDIR/workers $out";
        };
        html-grammars = config.npmTask {
          name = "html-grammars";
          files = [ (root + "/grammar.ts") ];
          script = ''
            node languages/html/grammar.ts $TMPDIR/grammars html
            node languages/html/grammar.ts $TMPDIR/grammars css
          '';
          installPhase = "cp -r $TMPDIR/grammars $out";
        };
      };

      checks = {
        html-conformance = cp.checkLanguage pkgs packages.html {
          diagnostic.text = "<b><i>text</b></i>\n";
          hover = {
            text = "<ul>\n  <li>One</li>\n</ul>\n";
            line = 1;
            character = 4;
            contains = "An entry of a list";
          };
          completion = {
            text = "<p>One</p>\n<bu\n";
            line = 1;
            character = 3;
            label = "button";
          };
          wordCompletion = {
            text = "<p style=\"font-si\">One</p>\n";
            line = 0;
            character = 17;
            label = "font-size";
          };
          definition = {
            text = "<style>\n  :root { --ink: teal }\n  p { color: var(--ink) }\n</style>\n<p>One</p>\n";
            line = 2;
            character = 20;
            target.line = 1;
          };
          documentContext = {
            text = "<link rel=\"stylesheet\" href=\"style.css\">\n<p class=\"note\">One</p>\n";
            files = [ beside ];
            prelude = "<h1>Notes</h1>";
          };
        };
        css-conformance = cp.checkLanguage pkgs packages.css {
          diagnostic.text = "p { colr: red }\n";
          hover = {
            text = "p { gap: 1rem }\n";
            line = 0;
            character = 5;
            contains = "The room between the items";
          };
          completion = {
            text = "p { colo }\n";
            line = 0;
            character = 8;
            label = "color";
          };
          wordCompletion = {
            text = "p { font-si }\n";
            line = 0;
            character = 11;
            label = "font-size";
          };
          definition = {
            text = ":root { --ink: teal }\np { color: var(--ink) }\n";
            line = 1;
            character = 17;
            target.line = 0;
          };
        };

        html-behaviour = config.npmTask {
          name = "html-behaviour";
          full = true;
          files = [
            (root + "/behaviour.check.ts")
            (root + "/examples")
          ];
          script = "node --expose-gc languages/html/behaviour.check.ts ${packages.html} ${packages.css}";
        };
      };
    };
}
