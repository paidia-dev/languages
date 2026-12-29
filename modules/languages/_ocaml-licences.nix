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
  # The files with the licence of a package whose source has none at its top.
  texts ? { },
  # Whether a program holds js_of_ocaml's `zstd.js', which is fzstd (MIT): js_of_ocaml adds it to one
  # that reads compressed `Marshal' data, and checks.npm finds it there.
  fzstd ? false,
  # Whether the program comes from others, compiled with packages of their own versions: the texts are of
  # `packages' alone, and <id>.SOURCE.txt names `parts' alone.
  bundled ? false,
  # The patches of those parts here (_source.nix).
  changes ? [ ],
}:
let
  inherit (pkgs) lib;
  source = import ./_source.nix { inherit pkgs; };

  # The LGPL packages as SPDX writes them, from their own files: nixpkgs names neither the linking
  # exception nor `or later'. Of js_of_ocaml-compiler it is its runtime, which a program holds.
  linking = version: "LGPL-${version} WITH OCaml-LGPL-linking-exception";
  lesser = {
    ${compiler} = linking "2.1-only";
    bindlib = "LGPL-3.0-only";
    camlp-streams = linking "2.1-only";
    js_of_ocaml-compiler = linking "2.1-only";
    menhirLib = linking "2.0-only";
    ocamlgraph = linking "2.1-only";
    re = linking "2.1-or-later";
    stdlib-shims = linking "2.1-only";
    ubase = "LGPL-3.0-or-later";
    zarith = linking "2.0-only";
  };
  all =
    map
      (name: {
        inherit name;
        package = scope.${name};
      })
      (
        lib.optionals (!bundled) [
          compiler
          "js_of_ocaml-compiler"
        ]
        ++ packages
      );

  # `ocaml5.5.2-findlib' is findlib.
  named = { name, package }: lib.last (builtins.match "(ocaml[0-9.]+-)?(.*)" (package.pname or name));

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
      cat ${toString (texts.${name} or ''"$source"/${directories.${name} or "."}/LICENSE*'')} > "$out/${
        named { inherit name package; }
      }.LICENSE"
    '';
in
pkgs.runCommand "ocaml-licences" { } ''
  mkdir $out
  ${lib.concatMapStrings one all}
  ${lib.optionalString fzstd ''
    cp ${
      pkgs.fetchurl {
        url = "https://raw.githubusercontent.com/101arrowz/fzstd/v0.1.1/LICENSE";
        hash = "sha256-YiSRGbt99uVDAPN6NxRcJqbUQgQQqsiIGhGcW0J891E=";
      }
    } $out/fzstd.LICENSE
  ''}
  cp ${
    source.file {
      inherit module changes;
      parts =
        parts
        ++ map (
          { name, package }:
          {
            inherit package;
            licence = lesser.${name} or "${named { inherit name package; }}.LICENSE";
          }
        ) (lib.optionals (!bundled) all);
    }
  } $out/${id}.SOURCE.txt
''
