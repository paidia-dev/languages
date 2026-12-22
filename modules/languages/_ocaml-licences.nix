# The licences of the OCaml packages linked into a program that OCaml's
# WebAssembly and JavaScript backends compile, as one directory of files,
# <package>.LICENSE: OCaml's runtime and the two backends', then the ones
# named, from each package's own source.
{
  pkgs,
  # Attribute names of nixpkgs' `ocamlPackages`.
  packages,
}:
let
  one =
    name:
    let
      package = pkgs.ocamlPackages.${name};
    in
    ''
      source=${package.src}
      if [ ! -d "$source" ]; then
        rm -rf unpacked
        mkdir unpacked
        tar xf "$source" -C unpacked --strip-components=1
        source=unpacked
      fi
      cp "$source"/LICENSE* "$out/${package.pname or name}.LICENSE"
    '';
in
pkgs.runCommand "ocaml-licences" { } ''
  mkdir $out
  ${pkgs.lib.concatMapStrings one (
    [
      "ocaml"
      "js_of_ocaml-compiler"
    ]
    ++ packages
  )}
''
