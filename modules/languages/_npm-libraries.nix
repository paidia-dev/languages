# The JavaScript and TypeScript packages' libraries (./_libraries.nix, docs/plan.md L61), and the
# case that checks both.
#
#   libraries   directories with a package.json and its package-lock.json, whose `dependencies' a
#               program can import: `[ ./npm ]'. A module below a package is asked for by name,
#               `{ src = ./npm; imports = [ "preact" "preact/hooks" ]; }'
#   sources     modules of the site's own, `{ mine = ./mine.ts; }', or a directory of them
#
# nixpkgs' importNpmLock fetches each package of the lock by its hash; no install script runs.
# languages/javascript/libraries.ts bundles them.
{ lib, pkgs }:
let
  nodejs = pkgs.nodejs_24;
in
{
  # The engine's arguments; `nodeModules' is this repository's, with Vite and TypeScript.
  added =
    nodeModules:
    {
      language,
      libraries,
      sources,
    }:
    import ./_libraries.nix { inherit lib pkgs; } {
      inherit
        language
        libraries
        sources
        nodeModules
        ;
      kind = "a directory with a package.json and its package-lock.json";
      describe =
        entry:
        let
          npmRoot = entry.src or entry;
        in
        {
          name = "${npmRoot}";
          path = "${pkgs.importNpmLock.buildNodeModules {
            inherit npmRoot nodejs;
            derivationArgs.npmRebuildFlags = [ "--ignore-scripts" ];
          }}";
        }
        // lib.optionalAttrs (entry ? imports) { inherit (entry) imports; };
      folder = "javascript";
      scripts = map (name: ../../languages/javascript + "/${name}") [
        "environment.ts"
        "libraries.ts"
        "library.ts"
      ];
    };

  # `checks.<id>-libraries' of either language (./_libraries-check.nix), as both run it.
  case =
    language: engine:
    let
      fixtures = ../../languages/javascript/fixtures;
    in
    {
      inherit language;
      # `preact/hooks' and the renderer work only with the one `preact' that the page has;
      # `ieee754' is CommonJS.
      package = engine {
        id = "${language}-libraries";
        name = "${language} with preact";
        aliases = [ ];
        libraries = [
          {
            src = fixtures + "/npm";
            imports = [
              "preact"
              "preact/hooks"
              "preact-render-to-string"
              "ieee754"
            ];
          }
        ];
        sources.greeting = pkgs.writeText "greeting.ts" ''
          import { h } from "preact";
          import { useState } from "preact/hooks";

          /** Greets one person. */
          export function Greeting({ name }: { name: string }) {
            const [greeting] = useState("Good day");
            return h("p", null, `''${greeting}, ''${name}!`);
          }
        '';
      };
      program = ''
        import { h } from "preact";
        import render from "preact-render-to-string";
        import { read, write } from "ieee754";
        import { Greeting } from "greeting";

        const bytes = new Uint8Array(4);
        write(bytes, 1.5, 0, true, 23, 4);
        console.log(render(h(Greeting, { name: "Ada" })), read(bytes, 0, true, 23, 4));
        const { Fragment } = await import("preact");
        console.log(typeof Fragment);
      '';
      prints = "<p>Good day, Ada!</p> 1.5\nfunction\n";
      hover = {
        "Greeting, {" = "Greets one person.";
        "render(h" = "VNode";
      };
      completion."from \"preact" = "preact-render-to-string";
      missing = {
        program = "import chunk from \"lodash\";\nconsole.log(chunk);\n";
        message = "This playground has preact, preact/hooks, preact-render-to-string, ieee754, greeting.";
      };
      refused = [
        {
          package = engine { libraries = [ (fixtures + "/needs-node") ]; };
          message = "graceful-fs: it needs Node.js's own module ";
        }
        {
          package = engine {
            sources.wrong = pkgs.writeText "wrong.ts" "export const n: number = \"one\";\n";
          };
          message = "wrong: index.ts:1:14: Type 'string' is not assignable to type 'number'.";
        }
      ];
    };
}
