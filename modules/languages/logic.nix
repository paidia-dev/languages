# The logic packages, built on deduxit (github:deduxit/deduxit, EUPL-1.2;
# languages/logic, the framework's docs/plan.md D37): five language packages from one build.
#
#   packages.logic            ordinary logic: classical, intuitionistic and
#                             minimal, propositional and first-order
#   packages.linear-logic     linear logic: classical, intuitionistic, affine,
#                             Mix, cyclic, the Lambek calculus
#   packages.modal-logic      the modal systems K to S5
#   packages.lambda           untyped, simply typed and System F λ-terms, and
#                             the terms of a type
#   packages.calculus         calculi given as rule files: natural deduction
#                             (as trees and Fitch proofs), LK, LJ, LM, LL
#   engines.<id> pkgs { fragment ? ; id ? ; name ? ; aliases ? }
#                             for each of those ids: the same package with
#                             another default
#                             fragment, which a cell's `% fragment:' line
#                             overrides; the fragments are those of
#                             languages/logic/src/fragments.ts
#   packages.logic-server     server.js, the one worker, bundled, and
#                             deduxit_web_bg.wasm
#   packages.deduxit-web      deduxit's WebAssembly build, from its flake
#   packages.logic-font       font.css, the font of the drawings
#   packages.logic-notices    the notices of the crates and of Rust's standard library
#   checks.<id>-conformance   the conformance kit on each package
#   checks.logic-behaviour    what each output says in each logic that a pragma names, proofs built by
#                             their buttons, and what a package says of a cell that it judges in another
#                             logic, or that has no end
#                             (languages/logic/behaviour.check.ts)
#   checks.logic-rocq         the exported Rocq files compile in the Rocq package
#                             (languages/logic/rocq.check.ts)
#   checks.logic-default-fragment
#                             an engine's default fragment reaches its config.json
#
# The packages differ by `config.json': the package's id, its default
# fragment, and by the outputs, the grammar and the examples. The worker loads deduxit's module with
# `fetch', so its policy is `wasm'. Not shipped: deduxit's PNG and PDF
# renderers (deduxit_web_render), which nothing here calls.
#
# deduxit's drawings name the font Euler Math and hold none. The packages put it into each
# drawing (languages/logic/font.py): the 247 characters that deduxit sets, from the font file
# in deduxit's source (OFL-1.1).
#
# deduxit's flake follows this one's nixpkgs and Rust inputs (flake.nix), so
# one wasm-bindgen CLI serves both; deduxit fails its own build if the
# nixpkgs here has none that matches its lock.
{
  inputs,
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/logic;

  kinds = {
    text = "text/plain";
    code = "application/vnd.playground.code+json";
    tree = "application/vnd.playground.tree+json";
    graph = "application/vnd.playground.graph+json";
    table = "application/vnd.playground.table+json";
    svg = "image/svg+xml";
    diagnostics = "application/vnd.playground.diagnostics+json";
  };

  output =
    {
      id,
      title,
      trigger ? "demand",
      carries ? [ ],
      timeoutMs ? 30000,
    }:
    {
      inherit id title timeoutMs;
      triggers = [ trigger ];
      kinds = map (k: kinds.${k}) (
        carries
        ++ [
          "text"
          "diagnostics"
        ]
      );
    };

  # Run's outputs (D56): the verdict, and beside it the evidence, each a pane.
  run = output {
    id = "run";
    title = "Verdict";
    trigger = "run";
  };
  proof = output {
    id = "proof";
    title = "Proof";
    trigger = "run";
    carries = [ "tree" ];
  };
  countermodel =
    carries:
    output {
      id = "countermodel";
      title = "Countermodel";
      trigger = "run";
      inherit carries;
    };
  steps = output {
    id = "steps";
    title = "Step by step";
    carries = [ "tree" ];
  };
  drawing = output {
    id = "drawing";
    title = "Drawing";
    carries = [ "svg" ];
  };
  export = output {
    id = "export";
    title = "Export";
    carries = [ "code" ];
  };

  languages = {
    logic = {
      name = "Logic";
      description = "Ordinary logic by deduxit: classical, intuitionistic and minimal, propositional and first-order, with equality. Proofs as trees, step by step, countermodels, truth tables and tableaux.";
      aliases = [ "fol" ];
      extensions = [ ".logic" ];
      ext = "logic";
      scope = "source.deduxit.logic";
      fragment = "classical";
      outputs = [
        run
        proof
        # A Kripke model, or for a first-order sequent a finite structure.
        (countermodel [
          "graph"
          "table"
        ])
        steps
        (output {
          id = "table";
          title = "Truth table";
          carries = [ "table" ];
        })
        (output {
          id = "tableau";
          title = "Tableau";
          carries = [ "tree" ];
        })
        drawing
        export
      ];
      examples = [
        {
          name = "No whale is a fish";
          file = "whale";
        }
        {
          name = "The drinker's paradox";
          file = "drinker";
        }
        {
          name = "Everybody loves somebody";
          file = "structure";
        }
        {
          name = "A wet street does not prove rain";
          file = "countermodel";
        }
        {
          name = "Peirce's law, intuitionistically";
          file = "peirce";
        }
        {
          name = "A syntax error";
          file = "error";
          status = "error";
        }
      ];
    };

    linear-logic = {
      name = "Linear logic";
      description = "Linear logic by deduxit: classical, intuitionistic, affine, Mix, cyclic and the Lambek calculus, propositional and first-order. Proofs as trees, step by step, proof nets, λ-terms.";
      aliases = [ "ll" ];
      extensions = [ ".ll" ];
      ext = "ll";
      scope = "source.deduxit.linear-logic";
      fragment = "classical";
      outputs = [
        run
        proof
        steps
        (output {
          id = "net";
          title = "Proof net";
          carries = [ "svg" ];
        })
        (output {
          id = "term";
          title = "λ-term";
          carries = [ "code" ];
        })
        drawing
        export
      ];
      examples = [
        {
          name = "Hydrogen burns to water";
          file = "water";
        }
        {
          name = "One ticket for two people";
          file = "no-copy";
        }
        {
          name = "A recipe is used again and again";
          file = "exponential";
        }
        {
          name = "A menu, and who chooses";
          file = "menu";
        }
        {
          name = "A sentence as a proof";
          file = "lambek";
        }
        {
          name = "A syntax error";
          file = "error";
          status = "error";
        }
      ];
    };

    modal-logic = {
      name = "Modal logic";
      description = "Modal logic by deduxit, the systems K to S5: derivations in labelled calculi, and Kripke countermodels.";
      aliases = [ "modal" ];
      extensions = [ ".modal" ];
      ext = "modal";
      scope = "source.deduxit.modal-logic";
      fragment = "K";
      outputs = [
        run
        proof
        (countermodel [ "graph" ])
        drawing
        export
      ];
      examples = [
        {
          name = "What follows from what I know";
          file = "k-axiom";
        }
        {
          name = "Do I know what I know? Not in K";
          file = "four-in-k";
        }
        {
          name = "Do I know what I know? In S4 I do";
          file = "four-in-s4";
        }
        {
          name = "A syntax error";
          file = "error";
          status = "error";
        }
      ];
    };

    lambda = {
      name = "λ-calculus";
      description = "Untyped, simply typed and System F λ-terms by deduxit: types, normal forms, reduction steps, typing derivations, and the terms of a type.";
      aliases = [ "lambda-calculus" ];
      extensions = [ ".lambda" ];
      ext = "lambda";
      scope = "source.deduxit.lambda";
      fragment = "system-f";
      outputs = [
        (run // { title = "Result"; })
        (countermodel [ "graph" ])
        (output {
          id = "steps";
          title = "Reduction";
          carries = [ "code" ];
        })
        (output {
          id = "derivation";
          title = "Typing";
          carries = [ "tree" ];
        })
        drawing
        export
      ];
      examples = [
        {
          name = "Three applied to two is eight";
          file = "power";
        }
        {
          name = "One function after the other";
          file = "compose";
        }
        {
          name = "The two programs of a type";
          file = "inhabited";
        }
        {
          name = "A type without a program";
          file = "empty";
        }
        {
          name = "A function that is given itself";
          file = "polymorphic";
        }
        {
          name = "An ill-typed term";
          file = "ill-typed";
          status = "error";
        }
      ];
    };

    calculus = {
      name = "Calculi";
      description = "Natural deduction and sequent calculi given as rule files, by deduxit: proofs as trees or Fitch proofs, built step by step.";
      aliases = [ "nd" ];
      extensions = [ ".calculus" ];
      ext = "calculus";
      scope = "source.deduxit.calculus";
      fragment = "NK";
      outputs = [
        run
        proof
        steps
        drawing
        (output {
          id = "fitch";
          title = "Fitch proof";
          carries = [ "svg" ];
        })
        export
      ];
      examples = [
        {
          name = "To be, or not to be";
          file = "excluded-middle";
        }
        {
          name = "The same, without proofs by contradiction";
          file = "excluded-middle-nj";
        }
        {
          name = "No alarm, so no smoke";
          file = "alarm";
        }
        {
          name = "A syntax error";
          file = "error";
          status = "error";
        }
      ];
    };
  };

  ids = builtins.attrNames languages;

  # The package of `id', its default fragment `fragment'.
  mkPackage =
    pkgs: id:
    {
      fragment ? languages.${id}.fragment,
    }:
    let
      l = languages.${id};
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system}) logic-server logic-font logic-notices;
      web = inputs.deduxit.packages.${system}.deduxit-web;
      source = {
        inherit (l)
          name
          description
          aliases
          extensions
          outputs
          ;
        version = "deduxit ${web.version}";
        grammar = {
          scopeName = l.scope;
          path = "${id}.tmLanguage.json";
        };
        editor = {
          comments = {
            line = "%";
          };
          brackets = [
            [
              "("
              ")"
            ]
          ];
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
                files = [
                  "server.js"
                  "deduxit_web_bg.wasm"
                  "font.css"
                  "config.json"
                ];
                policy = "wasm";
              }
            ];
          }
        ];
        examples = map (
          e:
          {
            inherit (e) name;
            path = "examples/${e.file}.${l.ext}";
            expected = "examples/${e.file}.expected";
          }
          // lib.optionalAttrs (e ? status) { inherit (e) status; }
        ) l.examples;
        # The server and the grammars are this repository's; the module and its
        # notices are deduxit's (EUPL-1.2) and the crates linked into it; the font is OFL-1.1.
        license = "(MIT OR Apache-2.0) AND EUPL-1.2 AND Apache-2.0 AND MIT AND BSD-2-Clause AND BSD-3-Clause AND OFL-1.1 AND Unicode-3.0 AND Zlib AND Apache-2.0 WITH LLVM-exception";
      };
      src = pkgs.runCommand "playground-${id}-files" { } ''
        mkdir -p $out/examples
        cp ${logic-server}/{server.js,deduxit_web_bg.wasm} ${logic-font}/font.css $out/
        cp ${
          pkgs.writeText "config.json" (
            builtins.toJSON {
              inherit id fragment;
            }
          )
        } $out/config.json
        cp ${web}/LICENSE $out/deduxit.LICENSE
        cp ${logic-notices}/* $out/
        cp ${inputs.deduxit}/cli/fonts/OFL.txt $out/Euler-Math.LICENSE
        cp ${
          (import ./_source.nix { inherit pkgs; }).file {
            module = "modules/languages/logic.nix";
            parts = [
              {
                name = "deduxit ${web.version}";
                licence = "EUPL-1.2";
                url = "https://github.com/deduxit/deduxit/tree/v${web.version}";
              }
            ];
          }
        } $out/deduxit.SOURCE.txt
        cp ${root}/${id}.tmLanguage.json $out/
        cp ${root}/examples/${id}/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs { inherit id src source; };

  # What each package's conformance probes: a diagnostic, hover and completion.
  probes = {
    logic = {
      diagnostic.text = "a -> |- b\n";
      hover = {
        text = "a -> b |- b\n";
        line = 0;
        character = 2;
        contains = "implication";
      };
      completion = {
        text = "a |- \n";
        line = 0;
        character = 5;
        label = "forall";
      };
    };
    linear-logic = {
      diagnostic.text = "A -o\n";
      hover = {
        text = "A -o B |- B\n";
        line = 0;
        character = 2;
        contains = "linear implication";
      };
      completion = {
        text = "A |- \n";
        line = 0;
        character = 5;
        label = "par";
      };
    };
    modal-logic = {
      diagnostic.text = "[]p ->\n";
      hover = {
        text = "[]p -> p\n";
        line = 0;
        character = 0;
        contains = "necessarily";
      };
      completion = {
        text = "p |- \n";
        line = 0;
        character = 5;
        label = "<>";
      };
    };
    lambda = {
      diagnostic.text = "\\x:a. x x\n";
      hover = {
        text = "\\x:a. x\n";
        line = 0;
        character = 0;
        contains = "abstraction";
      };
      completion = {
        text = "x : a |- \n";
        line = 0;
        character = 9;
        label = "fst";
      };
    };
    calculus = {
      diagnostic.text = "a -> b ->\n";
      hover = {
        text = "a /\\ b |- a\n";
        line = 0;
        character = 3;
        contains = "conjunction";
      };
      completion = {
        text = "% fragment: \n";
        line = 0;
        character = 12;
        label = "NJ";
      };
    };
  };
in
{
  config = {
    flake.engines = lib.genAttrs ids (id: cp.mkEngine id (pkgs: mkPackage pkgs id));

    perSystem =
      {
        config,
        pkgs,
        system,
        ...
      }:
      let
        packages = lib.genAttrs ids (id: mkPackage pkgs id { });

        # The Rocq package with the two libraries that an exported file may name. Of NanoYalla,
        # only what a certificate imports: its other files need more.
        rocq = self.engines.rocq pkgs {
          sources = {
            NanoYalla = builtins.path {
              name = "nanoyalla";
              path = "${inputs.deduxit.inputs.nanoyalla}/nanoyalla";
              filter =
                path: _:
                builtins.elem (baseNameOf path) [
                  "nanoll.v"
                  "macroll.v"
                ];
            };
            Deduxit = "${inputs.deduxit.inputs.rocq-deduxit}/theories";
          };
        };
      in
      {
        toolchains.deduxit = {
          source = "https://github.com/deduxit/deduxit";
          languages = [
            "logic"
            "linear-logic"
            "modal-logic"
            "lambda"
            "calculus"
          ];
        };

        packages = {
          # The notices of the crates, as deduxit's build writes them for HTML, and Rust's standard
          # library's, which it leaves out.
          logic-notices =
            let
              rust = import ./_crates/notices.nix { inherit pkgs; } {
                name = "rust";
                toolchain = (inputs.rust-overlay.lib.mkRustBin { } pkgs).fromRustupToolchainFile (
                  inputs.deduxit + "/rust-toolchain.toml"
                );
              };
            in
            pkgs.runCommand "logic-notices" { nativeBuildInputs = [ pkgs.python3 ]; } ''
              mkdir $out
              python3 -Ic 'import html, sys; sys.stdout.write(html.unescape(sys.stdin.read()))' \
                < ${config.packages.deduxit-web}/THIRD-PARTY-NOTICES.txt > $out/deduxit.THIRD-PARTY-NOTICES.txt
              cp ${rust}/* $out/
            '';
          deduxit-web = inputs.deduxit.packages.${system}.deduxit-web;
          logic-font =
            pkgs.runCommand "logic-font"
              {
                nativeBuildInputs = [
                  (pkgs.python3.withPackages (p: [
                    p.brotli
                    p.fonttools
                  ]))
                ];
              }
              ''
                mkdir $out
                python3 ${root + "/font.py"} ${inputs.deduxit} $out/font.css
              '';
          logic-server = config.npmTask {
            name = "logic-server";
            files = [
              (lib.fileset.fileFilter (f: !lib.hasSuffix ".test.ts" f.name && f.hasExt "ts") root)
              (root + "/deduxit-web.d.ts")
            ];
            # A copy of deduxit's build, so the bundle's module comment names a path in the
            # build, not the store. Its wasm holds the paths of the toolchain and the vendored
            # crates in its panic messages (deduxit does not remap them: D74 of the framework);
            # they become the same-length `eeee…' path, which leaves the module valid. Drop the
            # `sed' when deduxit's build remaps its source paths.
            script = ''
              cp -r --no-preserve=mode ${config.packages.deduxit-web} deduxit-web
              LC_ALL=C sed -i -E 's|/nix/store/[a-z0-9]{32}-|/nix/store/eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee-|g' \
                deduxit-web/deduxit_web_bg.wasm
              node languages/logic/build.ts $TMPDIR/server $PWD/deduxit-web
            '';
            installPhase = "cp -r $TMPDIR/server $out";
          };
        }
        // packages;

        checks = {
          logic-behaviour = config.npmTask {
            name = "logic-behaviour";
            full = true;
            files = [ (root + "/behaviour.check.ts") ];
            script = "node languages/logic/behaviour.check.ts ${packages.logic} ${packages.linear-logic} ${packages.lambda} ${packages.calculus} ${packages.modal-logic}";
          };
          logic-rocq = config.npmTask {
            name = "logic-rocq";
            full = true;
            files = [ (root + "/rocq.check.ts") ];
            script = "node languages/logic/rocq.check.ts ${packages.logic} ${packages.linear-logic} ${rocq}";
          };

          # An engine with another default fragment writes it to config.json.
          logic-default-fragment =
            pkgs.runCommand "check-logic-default-fragment" { nativeBuildInputs = [ pkgs.jq ]; }
              ''
                jq -e '.id == "logic" and .fragment == "intuitionistic"' \
                  ${self.engines.logic pkgs { fragment = "intuitionistic"; }}/config.json
                jq -e '.fragment == "S5"' \
                  ${self.engines.modal-logic pkgs { fragment = "S5"; }}/config.json
                touch $out
              '';
        }
        // lib.concatMapAttrs (id: _: {
          "${id}-conformance" = cp.checkLanguage pkgs packages.${id} probes.${id};
        }) packages;
      };
  };
}
