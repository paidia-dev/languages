# `checks.docs-languages': what README.md and docs/ say of each language is what its package is, for
# every package of `packageIds' and those on a remote. Evaluation alone: no package is built. It
# holds, against each manifest,
#
#   docs/languages.md   an entry for each language: its name, the names that a page can give it and the
#                       version; the title of each output (the tests apart) in the line "Outputs"; the
#                       lines "Input", "Files", "Tests" and "Session" where the language has them, and
#                       only there; its name in the list by kind at the top; and the comparison of
#                       all, between its two comments
#   README.md           a row for each, that links to the entry, names its id and repeats its download
#                       size; and how many there are
#   docs/guide.md       the id in the list of routes
#
# An entry, a row or a name in the list by kind of a language that is not there fails too.
#
# The sizes themselves, and what the other lines of an entry say, are held by nothing.
#
#   nix build .#checks.x86_64-linux.docs-languages.table
#                       the comparison as it has to be, to copy into docs/languages.md
{ packageIds, ... }:
{
  perSystem =
    {
      config,
      lib,
      pkgs,
      ...
    }:
    let
      readmeText = builtins.readFile ../../README.md;
      pageText = builtins.readFile ../../docs/languages.md;
      guideText = builtins.readFile ../../docs/guide.md;

      # With those on a remote only. `sourceJson' is what the framework's `mkLanguage' writes the
      # manifest from.
      languages =
        map (id: builtins.fromJSON (builtins.unsafeDiscardStringContext config.packages.${id}.sourceJson))
          (
            packageIds
            ++ [
              "lean"
              "rocq-server"
            ]
          );

      takes = what: language: lib.any (o: lib.elem what (o.takes or [ ])) language.outputs;
      tests = language: lib.any (o: o.tests or false) language.outputs;
      session = language: lib.any (o: o.session or false) language.outputs;
      files = language: language.readsFiles or false;
      # Whether a program can ask for a line while it runs: in every build of its runner, or in the
      # first alone, which needs JSPI.
      asks =
        language:
        let
          can = lib.concatMap (
            w:
            lib.optionals (lib.elem "outputs" w.serves) (
              map (v: lib.elem "input" (v.features or [ ])) w.variants
            )
          ) language.workers;
        in
        if !lib.elem true can then
          ""
        else if lib.elem false can then
          "with JSPI"
        else
          "yes";

      row = cells: "|" + lib.concatMapStrings (c: if c == "" then " |" else " ${c} |") cells;
      yes = b: lib.optionalString b "yes";
      table = lib.concatStringsSep "\n" (
        [
          (row [
            "Language"
            "Input"
            "Arguments"
            "Asks"
            "Files"
            "Tests"
            "Session"
          ])
          "|---|---|---|---|---|---|---|"
        ]
        ++ map (
          l:
          row [
            "[${l.name}](#${l.id})"
            (yes (takes "stdin" l))
            (yes (takes "argv" l))
            (asks l)
            (yes (files l))
            (yes (tests l))
            (yes (session l))
          ]
        ) (lib.sortOn (l: lib.toLower l.name) languages)
      );

      # The ids at the places of a text that a pattern finds.
      found = pattern: text: map lib.head (lib.filter lib.isList (builtins.split pattern text));
      entries = found "<a id=\"([^\"]+)\"></a>\n###" pageText;
      rows = found "\n[|] [[][^]]+[]][(]docs/languages[.]md#([^)]+)[)]" readmeText;
      # The list by kind: the lines below each kind's own, up to the first section.
      kinds = found "[]][(]#([^)]+)[)]" (
        lib.concatStringsSep "\n" (
          lib.filter (lib.hasPrefix "  ") (lib.splitString "\n" (before "\n## " pageText))
        )
      );
      ids = map (l: l.id) languages;
      strangers =
        place: list: map (id: "${place}: ${id} is no language here") (lib.subtractLists ids list);

      after = mark: text: lib.concatStringsSep mark (lib.tail (lib.splitString mark text));
      before = mark: text: lib.head (lib.splitString mark text);

      problemsOf =
        l:
        let
          entry = before "\n## " (before "<a id=" (after "<a id=\"${l.id}\"></a>\n" pageText));
          head = "### ${l.name}\n\n${
            lib.concatMapStringsSep ", " (n: "`${n}`") ([ l.id ] ++ l.aliases or [ ])
          } · ${l.version}\n";
          # The line of an entry, with its continuation: "" where it has none.
          line = name: before "\n\n" (before "\n- **" (after "\n- **${name}:** " entry));
          flat = lib.replaceStrings [ "\n  " ] [ " " ];
          # "20.2 MB" of "20.2 MB, 6.8 MB of it for the editor."
          size = builtins.match "([0-9.]+ MB).*" (flat (line "Download"));
          held = name: there: [
            {
              ok = (line name != "") == there;
              is =
                if there then
                  "docs/languages.md: ${l.id} has no line \"${name}\", and its manifest has that"
                else
                  "docs/languages.md: ${l.id} has a line \"${name}\", and its manifest has none";
            }
          ];
        in
        map (p: p.is) (
          lib.filter (p: !p.ok) (
            [
              {
                ok = lib.hasPrefix head entry;
                is = "docs/languages.md: ${l.id}: the entry has to begin with <a id=\"${l.id}\"></a> and then\n${head}";
              }
              {
                ok = lib.hasInfix "`${l.id}`" (after "\n## Routes\n" guideText);
                is = "docs/guide.md: ${l.id} is not in the list of routes";
              }
              {
                ok = lib.hasInfix "\n| [${l.name}](docs/languages.md#${l.id}) | `${l.id}` |" readmeText;
                is = "README.md: no row that begins with | [${l.name}](docs/languages.md#${l.id}) | `${l.id}` |";
              }
              {
                ok =
                  let
                    cells = lib.splitString " | " (
                      before "\n" (after "\n| [${l.name}](docs/languages.md#${l.id}) | `${l.id}` | " readmeText)
                    );
                  in
                  lib.length cells > 1 && lib.elemAt cells 1 == (if size == null then "none" else lib.head size);
                is = "README.md: ${l.id}: the download is not that of docs/languages.md, ${
                  if size == null then "none" else lib.head size
                }";
              }
            ]
            ++ map (o: {
              # The title as whole words: "Outputs" is not "Output".
              ok =
                builtins.match "(.*[^[:alnum:]])?${lib.escapeRegex o.title}([^[:alnum:]].*)?" (
                  flat (line "Outputs")
                ) != null;
              is = "docs/languages.md: ${l.id}: \"${o.title}\" is not in the line \"Outputs\"";
            }) (lib.filter (o: !(o.tests or false)) l.outputs)
            ++ held "Input" (takes "stdin" l || takes "argv" l)
            ++ held "Files" (files l)
            ++ held "Tests" (tests l)
            ++ held "Session" (session l)
          )
        );

      problems =
        lib.concatMap problemsOf languages
        ++ strangers "docs/languages.md, the entries" entries
        ++ strangers "docs/languages.md, the list by kind" kinds
        ++ map (id: "docs/languages.md, the list by kind: ${id} is missing") (lib.subtractLists kinds ids)
        ++ strangers "README.md, the table" rows
        ++ lib.optional (!lib.hasInfix "There are ${toString (lib.length ids)}," readmeText) (
          "README.md: the number of languages is ${toString (lib.length ids)}: \"There are ${toString (lib.length ids)},\" is not there"
        )
        ++ lib.optional (!lib.hasInfix "-->\n${table}\n<!-- /compare -->" pageText) (
          "docs/languages.md: the comparison is not that of the manifests; print it with\n"
          + "nix build --no-link --print-out-paths .#checks.${pkgs.stdenv.hostPlatform.system}.docs-languages.table"
        );
    in
    {
      checks.docs-languages =
        pkgs.runCommand "check-docs-languages"
          {
            problems = lib.concatLines problems;
            passAsFile = [ "problems" ];
            passthru.table = pkgs.writeText "comparison.md" "${table}\n";
          }
          ''
            cat "$problemsPath"
            [ ! -s "$problemsPath" ] && touch $out
          '';
    };
}
