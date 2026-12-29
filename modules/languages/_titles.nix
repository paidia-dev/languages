# The titles of a package in other languages (docs/plan.md L70), from the one table of all packages,
# languages/titles.json. `cp.mkLanguage' (../flake-module.nix) adds them to each package it builds;
# `checks.titles' (../dev/checks.nix) lists the titles that the table lacks.
#
#   translated { src, source, … }
#       The arguments of `mkLanguage' with a file `l10n/<tag>.json' for each language that has a word
#       for one of the package's titles, named in the manifest's `l10n' (the framework's D205). The
#       files are written at the end of `src', a `runCommand', which costs no further copy of it.
#   titlesOf source
#       The titles in a manifest's source, each with where it stands: [ { title, at } … ].
#   titles
#       The titles that the table knows: those with words in other languages, and the names.
{ lib }:
let
  table = lib.importJSON ../../languages/titles.json;

  languages = lib.remove "note" (
    lib.unique (lib.concatMap lib.attrNames (lib.attrValues table.titles))
  );

  # The word for a title in a language, or null: where the table has none, or the English one.
  word =
    tag: title:
    let
      said = table.titles.${title}.${tag} or title;
    in
    if said == title then null else said;

  # Without what says nothing.
  said = lib.filterAttrs (_: value: value != null && value != { });

  # What `f' says of each thing of a list, by the thing's id.
  byId = f: things: said (lib.listToAttrs (map (thing: lib.nameValuePair thing.id (f thing)) things));

  # A package's file for a language, in the shape of the framework's `l10n.v1.json'.
  fileFor =
    source: tag:
    let
      titled = thing: word tag thing.title;
    in
    said {
      outputs = byId (
        output:
        said {
          title = titled output;
          options = byId (
            option:
            said {
              title = titled option;
              values = byId titled option.values;
            }
          ) (output.options or [ ]);
          params = byId titled (output.params or [ ]);
          parts = byId titled (output.parts or [ ]);
        }
      ) source.outputs;
      groups = byId titled (source.groups or [ ]);
    };
in
{
  titles = lib.attrNames table.titles ++ table.names;

  titlesOf =
    source:
    let
      at = place: thing: {
        inherit (thing) title;
        at = "${place} ${thing.id}";
      };
    in
    lib.concatMap (
      output:
      [ (at "output" output) ]
      ++ lib.concatMap (
        option:
        [ (at "output ${output.id}, option" option) ]
        ++ map (at "output ${output.id}, option ${option.id}, value") option.values
      ) (output.options or [ ])
      ++ map (at "output ${output.id}, parameter") (output.params or [ ])
      ++ map (at "output ${output.id}, part") (output.parts or [ ])
    ) source.outputs
    ++ map (at "group") (source.groups or [ ]);

  translated =
    { src, source, ... }:
    let
      files = said (lib.genAttrs languages (fileFor source));
    in
    lib.optionalAttrs (files != { }) {
      src = src.overrideAttrs (old: {
        buildCommand = ''
          ${old.buildCommand}
          mkdir $out/l10n
        ''
        + lib.concatStrings (
          lib.mapAttrsToList (tag: file: ''
            printf '%s\n' ${lib.escapeShellArg (builtins.toJSON file)} > $out/l10n/${tag}.json
          '') files
        );
      });
      source = source // {
        l10n = lib.mapAttrs (tag: _: { path = "l10n/${tag}.json"; }) files;
      };
    };
}
