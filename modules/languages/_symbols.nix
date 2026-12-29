# The symbols that a reader types by name in a language that is written with symbols no keyboard has
# (`editor.abbreviations' of the manifest, docs/plan.md L116), from the table of the language's own editor:
#
#   import ./_symbols.nix { inherit pkgs; } {
#     id = "agda";            also the form of the table (languages/symbols.ts)
#     table = <file>;
#     licence = <file>;       the licence's text
#     from = "<address>";     where the table is, for the notice
#   }  ->  a directory with symbols.json and symbols.LICENSE.txt, for the package
#
# `languages/<id>/first-symbols.json' has the symbols that stand first in the list.
{ pkgs }:
{
  id,
  table,
  licence,
  from,
}:
pkgs.runCommand "${id}-symbols"
  {
    nativeBuildInputs = [ pkgs.nodejs_26 ];
    notice = ''
      symbols.json is made from
      ${from}
      Some names are left out, and some symbols stand first or have another name. The licence of that file:
    '';
  }
  ''
    mkdir $out
    node ${../../languages/symbols.ts} ${id} ${table} \
      ${../../languages + "/${id}/first-symbols.json"} $out/symbols.json
    { printf '%s\n' "$notice"; cat ${licence}; } > $out/symbols.LICENSE.txt
  ''
