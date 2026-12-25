# The notice of a grammar that a package takes from Shiki's `@shikijs/langs':
#
#   import ./_grammar-notice.nix { inherit pkgs; } [ "go" ]  ->  a text file
#
# Shiki takes its grammars from tm-grammars, which takes each from a project of its own, under that
# project's licence. The npm package that Shiki publishes has only Shiki's licence; the list of the
# projects, with their texts, is tm-grammars' NOTICE. The file has the sections of the grammars named
# (files of `@shikijs/langs', without `.mjs') and tm-grammars' own licence. The package's `license'
# names what they say.
#
# To move: when Shiki moves in package-lock.json, this fails. Take the version of tm-grammars that
# the new Shiki was built with (`devDependencies' or the catalog of its repository, at that tag).
{ pkgs }:
let
  shiki = "4.6.1";
  tmGrammars = pkgs.fetchzip {
    url = "https://registry.npmjs.org/tm-grammars/-/tm-grammars-1.32.22.tgz";
    hash = "sha256-ppePYcq2a8G+E5XFF7Gjn8n3/8plh9b4TAb60Q2FPtE=";
  };
  locked =
    (builtins.fromJSON (builtins.readFile ../../package-lock.json))
    .packages."node_modules/@shikijs/langs".version;
in
assert pkgs.lib.assertMsg (locked == shiki)
  "Shiki moved from ${shiki} to ${locked}: move tm-grammars in modules/languages/_grammar-notice.nix with it";
names:
pkgs.runCommand "grammar-notice" { } ''
  {
    printf 'The grammar comes from Shiki (https://shiki.style), which takes it from the project named here\nby way of tm-grammars. It is changed here where this package says so.\n\n'
    for name in ${toString names}; do
      # A section goes from one line of `=' to the next, and begins with the files it is of.
      awk -v file=" $name.json" '
        /^={60,}$/ { if (own) exit; next }
        /^Files: / { line = $0; sub(/^Files:/, "", line); gsub(/ +/, " ", line)
                     own = index(line ",", file ",") > 0 }
        own
      ' ${tmGrammars}/NOTICE > section
      grep -q '^License: ' section || { echo "tm-grammars names no licence of $name" >&2; exit 1; }
      cat section
      printf '%s\n' '------------------------------------------------------------------------'
    done
    printf '\ntm-grammars:\n\n'
    cat ${tmGrammars}/LICENSE
  } > $out
''
