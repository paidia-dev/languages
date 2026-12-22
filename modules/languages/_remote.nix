# What the packages on a remote share (lean.nix, rocq-server.nix):
#
#   import ./_remote.nix { inherit pkgs; }  ->  {
#     nodejs         the Node that runs their workers: without npm, which a worker never calls
#     notices id ps  the licence texts of Node and of the packages `ps' whose files a jail holds, a
#                    directory each; a worker carries it as `licenses/' beside its `remote.js'
#   }
{ pkgs }:
let
  inherit (pkgs) lib;
in
rec {
  nodejs = pkgs.nodejs-slim_24;

  # Out of each package's source: nixpkgs installs few of them. The texts lie at its top or one
  # directory down, but for one in Node (minimatch's, which Node's own list leaves out) and one in
  # Rocq (the `sos' of its micromega plugin).
  notices =
    id: parts:
    pkgs.runCommand "${id}-licenses" { } ''
      texts() {
        grep -Ei '^([^/]*/)?((deps/minimatch|plugins/micromega)/)?(licen[cs]e|copying|copyright|notice)[^/]*$'
      }
      ${lib.concatMapStrings (part: ''
        to=$out/${part.name}
        mkdir -p "$to"
        if [ -d ${part.src} ]; then
          (cd ${part.src} && find . -type f -printf '%P\n' | texts | xargs -d '\n' cp --parents -t "$to")
        else
          tar -tf ${part.src} | texts | xargs -d '\n' tar -C "$to" --strip-components=1 -xf ${part.src}
        fi
      '') ([ nodejs ] ++ parts)}
      chmod -R u+w $out
    '';
}
