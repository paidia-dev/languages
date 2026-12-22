# What the packages on a remote share (lean.nix, rocq-server.nix):
#
#   import ./_remote.nix { inherit pkgs; }  ->  {
#     nodejs         the Node that runs their workers
#     notices id { parts, named }  the licence texts of Node and of all that a jail holds, a directory
#                    each, with where its source is; a worker carries it as `licenses/' beside its
#                    `remote.js'
#   }
{ pkgs }:
let
  inherit (pkgs) lib;

  # Where a package's source is. `mirror://' is nixpkgs' own.
  mirrors = import (pkgs.path + "/pkgs/build-support/fetchurl/mirrors.nix");
  source =
    part:
    let
      url = lib.head (part.src.urls or [ part.meta.homepage ]);
      mirrored = builtins.match "mirror://([^/]*)/(.*)" url;
    in
    if mirrored == null then url else lib.head mirrors.${lib.head mirrored} + lib.last mirrored;

  # What Node needs of nixpkgs' that its own list of licences leaves out.
  system = [
    {
      part = pkgs.glibc;
      ids = [ "LGPL-2.1-or-later" ];
    }
    {
      part = pkgs.stdenv.cc.cc;
      ids = [
        "GPL-3.0-or-later"
        "GCC-exception-3.1"
      ];
    }
    {
      part = pkgs.libidn2;
      ids = [ "LGPL-3.0-or-later" ];
    }
    {
      part = pkgs.libunistring;
      ids = [ "LGPL-3.0-or-later" ];
    }
    {
      part = pkgs.sqlite;
      ids = [ "blessing" ];
    }
  ];

  start = part: ''
    to=$out/${part.name}
    mkdir -p "$to"
    echo ${lib.escapeShellArg "Its source: ${source part}"} >"$to/SOURCE"
  '';
in
rec {
  nodejs = pkgs.nodejs-slim_24;

  # `parts' are packages: the texts come out of their sources, as nixpkgs installs few of them. They
  # lie at a source's top or one directory down, or in the `doc' of an archive, but for one in Node
  # (minimatch's, which Node's own list leaves out) and one in Rocq (the `sos' of its micromega
  # plugin). `named' are those with a large source and a well-known licence: a `part' and the `ids'
  # of SPDX's texts.
  notices =
    id:
    {
      parts ? [ ],
      named ? [ ],
    }:
    pkgs.runCommand "${id}-licenses" { } ''
      texts() {
        grep -Ei '^([^/]*/)?((deps/minimatch|plugins/micromega|doc)/)?(licen[cs]e|copying|copyright|notice)[^/]*$'
      }
      ${lib.concatMapStrings (part: ''
        ${start part}
        if [ -d ${part.src} ]; then
          (cd ${part.src} && find . -type f -printf '%P\n' | texts | xargs -d '\n' cp --parents -t "$to")
        else
          tar -tf ${part.src} | texts | xargs -d '\n' tar -C "$to" --transform='s|^[^/]*/||' -xf ${part.src}
        fi
      '') ([ nodejs ] ++ parts)}
      ${lib.concatMapStrings (
        { part, ids }:
        start part
        + lib.concatMapStrings (id: ''
          cp ${pkgs.spdx-license-list-data.text}/text/${id}.txt "$to/"
        '') ids
      ) (system ++ named)}
      chmod -R u+w $out
    '';
}
