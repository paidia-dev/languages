# Where the source of what a package bundles is, as the GPL, LGPL, MPL, EPL and EUPL ask of whoever
# passes the program on (a site that serves the package, npm, a CDN):
#
#   import ./_source.nix { inherit pkgs; }  ->  {
#     urlOf part     the address of a nixpkgs package's source: the first that a browser opens, so no
#                    `ftp:', which nixpkgs still names for some
#     file { module; parts }
#                    `<id>.SOURCE.txt' of a language package. `module' is the file here that builds the
#                    parts, and a part one of
#                      { name; licence; url; }   `url' a string, or a list of them
#                      { package; licence; }     a nixpkgs package, for its name, version and `urlOf'
#   }
#
# checks.npm fails for a package under such a licence without the file, and for an address in one that
# is neither `https:' nor `http:'.
{ pkgs }:
let
  inherit (pkgs) lib;

  # `mirror://' is nixpkgs' own.
  mirrors = import (pkgs.path + "/pkgs/build-support/fetchurl/mirrors.nix");
in
rec {
  urlOf =
    part:
    let
      # opam-nix asks opam's archive cache first, and the upstream's address is the last.
      given = lib.filter (url: url != "") (
        [ (part.src.url or "") ] ++ lib.reverseList (part.src.urls or [ ])
      );
      resolved =
        url:
        let
          mirrored = builtins.match "mirror://([^/]*)/(.*)" url;
        in
        if mirrored == null then url else lib.head mirrors.${lib.head mirrored} + lib.last mirrored;
    in
    lib.findFirst (url: builtins.match "https?://.*" url != null) part.meta.homepage (
      map resolved given
    );

  file =
    { module, parts }:
    pkgs.writeText "source.txt" ''
      This package holds these programs and libraries in compiled form, or bundled. Their source is
      free to download:

      ${lib.concatMapStrings (
        part:
        let
          name =
            part.name
              or "${lib.last (builtins.match "(ocaml[0-9.]+-)?(.*)" part.package.pname)} ${part.package.version}";
          urls = lib.toList (part.url or (urlOf part.package));
        in
        "  ${name}: ${part.licence}\n" + lib.concatMapStrings (url: "    ${url}\n") urls
      ) parts}
      How they are built here, with each change to them: ${module} in
      https://github.com/paidia-dev/languages
    '';
}
