# The licences of the OCaml packages linked into a program that OCaml's
# WebAssembly and JavaScript backends compile, as one directory of files,
# <package>.LICENSE: OCaml's runtime and the two backends', then the ones
# named, from each package's own source; and <id>.SOURCE.txt (_source.nix),
# where those sources are, after `parts', the language's own.
{
  pkgs,
  id,
  # The module here that builds the program.
  module,
  # What <id>.SOURCE.txt names first.
  parts ? [ ],
  # Attribute names of `scope'.
  packages,
  scope ? pkgs.ocamlPackages,
  compiler ? "ocaml",
  # The directory of a package's licence in its source, where it is not the first.
  directories ? { },
}:
let
  inherit (pkgs) lib;
  source = import ./_source.nix { inherit pkgs; };

  # What js_of_ocaml-compiler's own files say beside nixpkgs' "GPL-2.0": its runtime is what a
  # program holds.
  exception = "LGPL-2.1-only with OCaml's linking exception";
  all =
    map
      (name: {
        inherit name;
        package = scope.${name};
      })
      (
        [
          compiler
          "js_of_ocaml-compiler"
        ]
        ++ packages
      );

  one =
    { name, package }:
    ''
      source=${package.src}
      if [ ! -d "$source" ]; then
        rm -rf unpacked
        mkdir unpacked
        tar xf "$source" -C unpacked --strip-components=1
        source=unpacked
      fi
      cp "$source"/${directories.${name} or "."}/LICENSE* "$out/${package.pname or name}.LICENSE"
    '';
in
pkgs.runCommand "ocaml-licences" { } ''
  mkdir $out
  ${lib.concatMapStrings one all}
  cp ${
    source.file {
      inherit module;
      parts =
        parts
        ++ map (
          { name, package }:
          {
            inherit package;
            licence =
              if name == compiler || name == "js_of_ocaml-compiler" then
                exception
              else
                "${package.pname or name}.LICENSE";
          }
        ) all;
    }
  } $out/${id}.SOURCE.txt
''
