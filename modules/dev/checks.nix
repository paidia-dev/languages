# What `nix flake check' covers beyond the `treefmt' check treefmt-nix adds
# on its own and `playwright-version' (playwright.nix). Each check is also a
# target of its own: `nix build --no-link .#checks.x86_64-linux.<name>'.
#
#   unit        vitest: the logic under languages/ and npm/ (*.test.ts)
#   typecheck   tsc --noEmit: strict TypeScript over the repository
#   lint        biome lint, from biome.json
#   deadnix     no unused nix bindings or arguments
#   docs-languages   every package of `packageIds', and those of a remote, is in README.md's
#               table (`nix build .#<id>`) and in docs/guide.md's list of routes,
#               the two lists that drift when a language is added; and README's table of
#               a page's tests has a row for each package with an output that takes them
#   titles      languages/titles.json has every title of every package's outputs, options, values,
#               parts and groups, and no other (docs/plan.md L70): evaluation, no package is built
#   licence-names   every licence that a package names is in the list of .claude/rules/licences.md:
#               evaluation, no package is built
#   reuse       `reuse lint': each tracked file has a licence, and each licence its text in LICENSES/
#   compiled-grammars   the grammars with rules written another way (languages/grammar-rules.ts,
#               docs/plan.md L73) are compiled in their packages: a package whose grammar
#               the framework cannot compile ships its source alone, and says so in the log only
#   no-input    a run says once that it has no input, in the languages that cannot ask for a line
#               (languages/no-input.check.ts, docs/plan.md L90)
#   answers     an output's text, a hover and a completion that no other check asks for
#               (languages/answers.check.ts, docs/plan.md L94)
#   long-print  a print longer than one message arrives whole, in each language that runs programs
#               (languages/long-print.check.ts, docs/plan.md L31)
#   language-inputs   no language package depends on a file of the framework
#               outside its protocol layer, worker library and builder (its
#               D77), so that a framework change to the UI rebuilds no
#               package: evaluation and a read of derivation files
#   lock-sources   every npm and Cargo lock of the repository takes each package from its registry,
#               under its own name and with a hash (the framework's script, its D102)
#   remote-sources   no language name in the framework's remote, wire, hosted
#               world or engine writer (its D1)
#
# Elsewhere: cache-parts (cache.nix), claude-hooks (claude-hooks.nix), e2e-<browser> (e2e.nix), npm (npm.nix),
# outdated (outdated.nix),
# site (site.nix), playgrounds, flake-module, flake-module-names, flake-module-merge and
# partition-pins (playgrounds.nix), module-sources (engine-arguments.nix), and
# each language's own (modules/languages/<id>.nix).
{
  inputs,
  packageIds,
  cp,
  ...
}:
{
  perSystem =
    {
      config,
      lib,
      pkgs,
      ...
    }:
    let
      inherit (config) fileSets;
      titles = import ../languages/_titles.nix { inherit lib; };

      # Those on a remote only are not in the list of the browser's packages.
      languageIds = packageIds ++ [
        "lean"
        "rocq-server"
      ];

      # `sourceJson': what the framework's `mkLanguage' writes the manifest from.
      sourceOf =
        id: builtins.fromJSON (builtins.unsafeDiscardStringContext config.packages.${id}.sourceJson);
      # The names of the languages that run a page's tests.
      tested = lib.concatStringsSep "\n" (
        map (id: (sourceOf id).name) (
          lib.filter (id: lib.any (output: output.tests or false) (sourceOf id).outputs) languageIds
        )
      );

      nixSources = lib.fileset.toSource {
        root = ../../.;
        fileset = lib.fileset.fileFilter (file: file.hasExt "nix") ../../.;
      };

      # Biome enables a rule domain when package.json depends on its library,
      # so the manifest comes along; only the files Biome reads otherwise.
      biomeSources = lib.fileset.toSource {
        root = ../../.;
        fileset = lib.fileset.unions [
          ../../biome.json
          ../../package.json
          (lib.fileset.fileFilter (
            f:
            lib.any f.hasExt [
              "ts"
              "tsx"
              "css"
              "json"
              "jsonc"
            ]
          ) ../../.)
        ];
      };

      # Everything TypeScript reads: the sources with their tests.
      typescriptSources = lib.fileset.unions [
        fileSets.npm
        # The TypeScript and JSON of the language packages, not their OCaml.
        (lib.fileset.fileFilter (f: f.hasExt "ts" || f.hasExt "json") ../../languages)
        # Text that a worker imports (`?raw`).
        ../../languages/java/junit
        ../../npm
        ../../.github/workflows/release.yml
        ../../tests
        ../../vitest.config.ts
        ../../playwright.config.ts
      ];
    in
    {
      checks = {
        language-inputs = cp.checkLanguageInputs pkgs (map (id: config.packages.${id}) packageIds);

        unit = config.npmTask {
          name = "unit";
          full = true;
          script = ''
            export HOME=$TMPDIR
            npm test
          '';
          # The documents, for the sentences that are true only until the first release.
          sources = lib.fileset.unions [
            typescriptSources
            ../../README.md
            ../../AGENTS.md
            ../../docs
          ];
        };

        typecheck = config.npmTask {
          name = "typecheck";
          full = true;
          script = "npm run typecheck";
          sources = typescriptSources;
        };

        lint = pkgs.runCommand "check-lint" { nativeBuildInputs = [ pkgs.biome ]; } ''
          cd ${biomeSources}
          biome lint --error-on-warnings
          touch $out
        '';

        docs-languages = pkgs.runCommand "check-docs-languages" { inherit tested; } ''
          fail=0
          for id in ${lib.escapeShellArgs languageIds}; do
            grep -qE "\.#$id\b" ${../../README.md} || { echo "README.md: no row for $id (nix build .#$id)"; fail=1; }
            grep -qF "\`$id\`" ${../../docs/guide.md} || { echo "docs/guide.md: $id not in the list of routes"; fail=1; }
          done
          rows=$(sed -n "/^### A page's tests/,/^### /p" ${../../README.md} |
            sed -n '/^|---/,$s/^| \([^|]*[^ |]\) *|.*/\1/p' | sed 's/, /\n/g' | sort)
          diff <(echo "$tested" | sort) <(echo "$rows") > differences ||
            { echo "README.md, \"A page's tests\": < has tests and no row, > has a row and no tests"; cat differences; fail=1; }
          [ $fail = 0 ] && touch $out
        '';

        no-input = config.npmTask {
          name = "no-input";
          full = true;
          files = [ ../../languages/no-input.check.ts ];
          script = "node languages/no-input.check.ts ${
            toString (
              map (id: config.packages.${id}) [
                "bqn"
                "clojurescript"
                "dart"
                "elpi"
                "forth"
                "haskell"
                "idris2"
                "javascript"
                "logo"
                "lua"
                "ocaml"
                "oxcaml"
                "php"
                "prolog"
                "r"
                "typescript"
              ]
            )
          }";
        };

        answers = config.npmTask {
          name = "answers";
          full = true;
          files = [ ../../languages/answers.check.ts ];
          script = "node languages/answers.check.ts ${
            toString (
              map (id: config.packages.${id}) [
                "abella"
                "bqn"
                "clingo"
                "clojurescript"
                "common-lisp"
                "csharp"
                "dart"
                "egglog"
                "elpi"
                "erlang"
                "fortran"
                "fsharp"
                "gleam"
                "go"
                "haskell"
                "java"
                "logo"
                "lua"
                "minizinc"
                "nix"
                "prolog"
                "python"
                "r"
                "ruby"
                "scheme"
                "smtlib"
                "sml"
                "sql"
                "typescript"
                "zig"
              ]
            )
          }";
        };

        long-print = config.npmTask {
          name = "long-print";
          full = true;
          files = [ ../../languages/long-print.check.ts ];
          script = "node languages/long-print.check.ts ${
            toString (
              map (id: config.packages.${id}) [
                "arm64"
                "bqn"
                "c"
                "clingo"
                "clojurescript"
                "common-lisp"
                "cpp"
                "csharp"
                "dart"
                "effekt"
                "egglog"
                "elixir"
                "elpi"
                "erlang"
                "forth"
                "fortran"
                "fsharp"
                "gleam"
                "go"
                "haskell"
                "idris2"
                "java"
                "javascript"
                "jq"
                "koka"
                "llvm-ir"
                "logo"
                "lua"
                "minizinc"
                "mips"
                "nix"
                "ocaml"
                "oxcaml"
                "php"
                "prolog"
                "python"
                "r"
                "riscv"
                "ruby"
                "scala"
                "scheme"
                "shell"
                "sml"
                "smtlib"
                "typescript"
                "uiua"
                "wat"
                "x86-64"
                "zig"
              ]
            )
          }";
        };

        compiled-grammars =
          pkgs.runCommand "check-compiled-grammars" { nativeBuildInputs = [ pkgs.jq ]; }
            ''
              for package in ${
                lib.escapeShellArgs (
                  map (id: "${config.packages.${id}}") [
                    "javascript"
                    "python"
                    "typescript"
                  ]
                )
              }; do
                jq -e .grammar.compiled "$package/manifest.json" || { echo "$package: its grammar is not compiled (nix log)" >&2; exit 1; }
              done
              touch $out
            '';

        # A manifest's `license' has only what the rule's list names, by its SPDX identifier.
        licence-names =
          let
            list = builtins.readFile ../../.claude/rules/licences.md;
            # The list's table: these are for one part of a package.
            only = {
              "BSD-3-Clause-Open-MPI" = [ "r" ];
              "CC-BY-4.0" = [
                "javascript"
                "typescript"
              ];
              "CC-BY-SA-3.0" = [ "typst" ];
              FSFAP = [ "typst" ];
              LicenseRef-Yves-Codet = [ "typst" ];
              WTFPL = [ "typst" ];
              hyphen-bulgarian = [ "typst" ];
              "LGPL-3.0-only WITH LGPL-3.0-linking-exception" = [ "rocq" ];
              "LPPL-1.3c" = [ "typst" ];
              "W3C-20150513" = [
                "javascript"
                "typescript"
                "wat"
              ];
            };
            licenceOf =
              id:
              (builtins.fromJSON (builtins.unsafeDiscardStringContext config.packages.${id}.sourceJson)).license;
            namesOf =
              licence:
              lib.filter (name: name != "") (
                map (part: if lib.isString part then lib.trim part else "") (
                  builtins.split " AND | OR |[()]" licence
                )
              );
            unknown = lib.concatMap (
              id:
              map (name: "${id}: ${name}") (
                lib.filter (name: !lib.hasInfix "`${name}`" list || !lib.elem id (only.${name} or [ id ])) (
                  lib.unique (namesOf (licenceOf id))
                )
              )
            ) languageIds;
          in
          pkgs.runCommand "check-licence-names" { problems = lib.concatStringsSep "\n" unknown; } ''
            if [ -n "$problems" ]; then
              echo "not in the list of .claude/rules/licences.md, so ask first (AGENTS.md, rule 7):" >&2
              echo "$problems" >&2
              exit 1
            fi
            touch $out
          '';

        # REUSE 3.3: each tracked file has its licence (REUSE.toml), and each licence its text (LICENSES/).
        reuse = pkgs.runCommand "check-reuse" { nativeBuildInputs = [ pkgs.reuse ]; } ''
          cd ${
            lib.fileset.toSource {
              root = ../../.;
              fileset = ../../.;
            }
          }
          reuse lint
          touch $out
        '';

        # Every lock, found by the end of its name, as the script finds it.
        lock-sources = pkgs.runCommand "check-lock-sources" { nativeBuildInputs = [ config.nodejs ]; } ''
          node ${inputs.paidia}/packages/build/lock-sources.ts ${
            lib.fileset.toSource {
              root = ../../.;
              fileset = lib.fileset.fileFilter (
                f:
                lib.any (name: lib.hasSuffix name f.name) [
                  "package-lock.json"
                  "npm-shrinkwrap.json"
                  "Cargo.lock"
                ]
              ) ../../.;
            }
          }
          touch $out
        '';

        titles =
          let
            used = lib.concatMap (
              id: map (title: title // { at = "${id}, ${title.at}"; }) (titles.titlesOf (sourceOf id))
            ) languageIds;
            missing = lib.filter ({ title, ... }: !lib.elem title titles.titles) used;
            stale = lib.subtractLists (map ({ title, ... }: title) used) titles.titles;
          in
          pkgs.runCommand "check-titles"
            {
              problems = lib.concatStringsSep "\n" (
                map ({ title, at }: "no entry for \"${title}\" (${at})") missing
                ++ map (title: "no package has the title \"${title}\"") stale
              );
            }
            ''
              if [ -n "$problems" ]; then
                echo "languages/titles.json:" >&2
                echo "$problems" >&2
                exit 1
              fi
              touch $out
            '';

        # D1 of the framework (its docs/plan.md): no language name in its
        # remote, the wire, the hosted world or the engine writer, whose
        # commands are data. The names are this repository's languages. `logic'
        # and `go' are also English words, `shell' one the framework's comments
        # use, `html' and `css' the formats of a page, `typescript' what it is
        # written in, so they count only as quoted ids. An id of one letter
        # (`c') is no word to look for, nor is `nix', whose store the remote
        # runs from. Its tests may name one: in Python, say, a site signs its
        # tickets.
        remote-sources =
          let
            words = [
              "css"
              "go"
              "html"
              "logic"
              "shell"
              "typescript"
            ];
            languageNames =
              lib.filter (id: lib.stringLength id > 1) (lib.subtractLists (words ++ [ "nix" ]) languageIds)
              ++ [
                "ghc"
                "coq"
                "javascript"
                "lean"
                "merlin"
              ];
          in
          pkgs.runCommand "check-remote-sources" { } ''
            cd ${inputs.paidia}
            if grep -rniE "(\\b(${lib.concatStringsSep "|" languageNames})\\b|[\"'\`](${lib.concatStringsSep "|" words})[\"'\`])" --include='*.ts' --exclude='*.test.ts' \
              packages/remote packages/conformance/remote-host.ts packages/conformance/world-host.ts \
              packages/build/engines.ts packages/protocol/remote.ts packages/protocol/framing.ts; then
              echo "a language name in the framework's remote, the wire, the hosted world or the engine writer (its D1)" >&2
              exit 1
            fi
            touch $out
          '';

        deadnix = pkgs.runCommand "check-deadnix" { nativeBuildInputs = [ pkgs.deadnix ]; } ''
          cd ${nixSources}
          deadnix --fail .
          touch $out
        '';
      };
    };
}
