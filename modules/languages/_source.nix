# Where the source of what a package bundles is, as the GPL, LGPL, MPL, EPL and EUPL ask of whoever
# passes the program on (a site that serves the package, npm, a CDN):
#
#   import ./_source.nix { inherit pkgs; }  ->  {
#     urlOf part     the address of a nixpkgs package's source: the first that a browser opens, so no
#                    `ftp:', which nixpkgs still names for some
#     file { module; parts ? ; crates ? ; changes ? }
#                    `<id>.SOURCE.txt' of a language package. `module' is the file here that builds the
#                    parts, and a part one of
#                      { name; licence; url; }   `url' a string, or a list of them
#                      { package; licence; }     a nixpkgs package, for its name, version and `urlOf'
#                    `crates' is the notices of a Rust program (_crates/notices.nix), whose crates under
#                    such a licence it adds. `changes' are the patches of those parts here: the file ends
#                    with them, so that who holds a package has the ones it was built with, whatever this
#                    repository has by then.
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
    {
      module,
      parts ? [ ],
      crates ? null,
      changes ? [ ],
    }:
    let
      named = pkgs.writeText "parts.txt" (
        lib.concatMapStrings (
          part:
          let
            name =
              part.name
                or "${lib.last (builtins.match "(ocaml[0-9.]+-)?(.*)" part.package.pname)} ${part.package.version}";
            urls = lib.toList (part.url or (urlOf part.package));
          in
          "  ${name}: ${part.licence}\n" + lib.concatMapStrings (url: "    ${url}\n") urls
        ) parts
      );
      pathOf = change: lib.removePrefix "${toString ../..}/" (toString change);
    in
    pkgs.runCommand "source.txt" { } ''
      {
        cat <<'EOF'
      This package holds these programs and libraries in compiled form, or bundled. Their source is
      free to download:

      EOF
        cat ${named} ${lib.optionalString (crates != null) "${crates.sources}/crates.txt"}
        cat <<'EOF'

      How they are built here${
        lib.optionalString (changes == [ ]) ", with each change to them"
      }: ${module} in
      https://github.com/paidia-dev/languages
      EOF
        ${lib.optionalString (
          changes != [ ]
        ) "printf '\nThe changes to them are at the end of this file.\n'"}
        ${lib.concatMapStrings (change: ''
          printf '\n======== The changes: %s ========\n\n' ${lib.escapeShellArg (pathOf change)}
          cat ${change}
        '') changes}
      } > $out
    '';
}
