# A site's own libraries, what is the same for every language that takes them (docs/plan.md L61).
# An engine's arguments are
#
#   libraries   published packages, a list. An entry is a package or a path, or, where nixpkgs has a
#               set for the language, a name in it; what a package needs comes with it
#   sources     the site's own code by name, `{ mine = ./mine; }'
#
# and several modules of a site may each add to both (the framework's flake module joins them).
#
#   import ./_libraries.nix { inherit lib pkgs; } {
#     language = "lua";                     # the id, which each message names
#     inherit libraries sources;            # the engine's arguments
#     set = pkgs.lua55Packages;             # where a name is looked up, if there is such a set,
#     setName = "pkgs.lua55Packages";       #   and how a message calls it,
#     kind = "a package";                   #   or what an entry is where there is none
#     needs = library: [ … ];               # the libraries that one needs, if a package says it
#     describe = library: { … };            # an entry for the build, if it is not `{ name; version; path }'
#     modules = "lua";                      # the extension of a source, if its files are modules
#     folder = "lua";                       # whose libraries.ts makes them, if not the id's
#     scripts = [ ../../languages/lua ];    # the files that script reads
#     arguments = [ "${wasm}/lua.wasm" ];   # what follows its input and its output
#     nativeBuildInputs = [ ];              # the tools it runs,
#     setup = "";                           #   and the shell that prepares them
#     nodeModules = …;                      # what the script imports from npm, if anything
#   }
#
# gives `built', the directory of `libraries.json' and each library's own files, which
# languages/<folder>/libraries.ts makes (languages/libraries-build.ts), and `files [ ".json" ]', what a
# worker's `files' add to load the list and the files of each that end so. The licence of each
# library is in the list, and its text beside its files (languages/licences.ts). What a library must be,
# and why one cannot be in the package, the language's script says when the package is built. Two
# libraries of one name, unless they are the same, are an error, as is a library with the name of a
# source.
{ lib, pkgs }:
{
  language,
  libraries,
  sources,
  set ? null,
  setName ? null,
  kind ? "a package, as nixpkgs has no set of them to find a name in",
  needs ? _: [ ],
  describe ? null,
  modules ? null,
  folder ? language,
  scripts,
  arguments ? [ ],
  nativeBuildInputs ? [ ],
  setup ? "",
  nodeModules ? null,
}:
let
  refuse = name: reason: throw "paidia: ${language}: ${name}: ${reason}";

  # A package's name and version, as its author gave them. A source has none but its place: what is in
  # it says what it is.
  named =
    library:
    let
      parsed = builtins.parseDrvName (library.name or "");
      name = library.pname or parsed.name;
      version = library.version or parsed.version;
    in
    {
      name = if name == "" || name == "source" then "${library}" else name;
    }
    // lib.optionalAttrs (version != "") { inherit version; };

  described =
    if describe != null then describe else library: named library // { path = "${library}"; };

  # What nixpkgs says of its licence, and its source for the text, which a built package mostly lacks.
  # A source that cannot be unpacked here has none. `free' names no licence.
  licensed =
    library:
    let
      licenses = lib.remove lib.licenses.free (lib.toList (library.meta.license or [ ]));
      name = l: if builtins.isString l then l else lib.licenses.toSPDX l;
    in
    lib.optionalAttrs (licenses != [ ]) {
      license = lib.concatMapStringsSep " AND " name licenses;
    }
    // lib.optionalAttrs (lib.isDerivation library && library ? src) {
      source = "${pkgs.runCommand "licences-of-${language}-library" { inherit (library) src; } ''
        mkdir unpacked $out
        (cd unpacked && unpackFile "$src") || true
        find unpacked -maxdepth 2 -type f \
          \( -iname '*licen[cs]e*' -o -iname 'copying*' -o -iname 'notice*' -o -iname 'copyright*' \) \
          -exec cp -t $out {} +
      ''}";
    };

  resolved =
    entry:
    if !builtins.isString entry || lib.hasPrefix "/" entry then
      entry
    else if set == null then
      refuse entry "a library is ${kind}"
    else
      set.${entry} or (refuse entry "${setName} has no such library");

  # Each library with those it needs, the ones named first.
  given =
    let
      add =
        neededBy: seen: entry:
        let
          library = resolved entry;
          one =
            licensed library
            // described library
            // lib.optionalAttrs (neededBy != null) {
              inherit neededBy;
            };
          # A name may be a store path, where the package's own files name it.
          key = builtins.unsafeDiscardStringContext one.name;
          known = seen.${key} or null;
        in
        if known == null then
          lib.foldl' (add one.name) (
            seen
            // {
              ${key} = one // {
                at = lib.length (lib.attrNames seen);
              };
            }
          ) (needs library)
        else if
          removeAttrs known [
            "at"
            "neededBy"
          ] == removeAttrs one [ "neededBy" ]
        then
          seen
        else
          refuse one.name "it is there twice, as ${known.version or "one"} and as ${one.version or "another"}";
      all = lib.foldl' (add null) { } libraries;
    in
    map (one: removeAttrs one [ "at" ]) (lib.sort (a: b: a.at < b.at) (lib.attrValues all));

  own = lib.mapAttrsToList (
    name: path:
    if lib.any (library: library.name == name) given then
      refuse name "it is the name of a library and of a source"
    else
      {
        inherit name;
      }
      // (
        if modules == null then
          { path = "${path}"; }
        else
          {
            modules = lib.mapAttrs (_: file: "${file}") (
              import ./_module-sources.nix { inherit lib; } modules { ${name} = path; }
            );
          }
      )
  ) sources;

  none = libraries == [ ] && sources == { };
in
if !builtins.isList libraries then
  throw "paidia: ${language}: `libraries' is a list of packages"
else if !builtins.isAttrs sources then
  throw "paidia: ${language}: `sources' names the site's own code, { name = ./path; }"
else
  {
    built =
      if none then
        pkgs.writeTextDir "libraries.json" "[]\n"
      else
        pkgs.runCommand "${language}-libraries"
          {
            nativeBuildInputs = [ pkgs.nodejs_24 ] ++ nativeBuildInputs;
            given = builtins.toJSON {
              inherit language;
              libraries = given;
              sources = own;
            };
            passAsFile = [ "given" ];
          }
          ''
            mkdir $out
            ${setup}
            cp -r ${
              lib.fileset.toSource {
                root = ../../languages;
                fileset = lib.fileset.unions (
                  [
                    ../../languages/libraries.ts
                    ../../languages/libraries-build.ts
                    ../../languages/licences.ts
                    ../../languages/pack.ts
                  ]
                  ++ scripts
                );
              }
            } languages
            ${lib.optionalString (nodeModules != null) "ln -s ${nodeModules}/node_modules node_modules"}
            node languages/${folder}/libraries.ts $givenPath $out ${lib.escapeShellArgs arguments}
          '';
    # Every file of a worker loads when it starts. Once the framework loads a `lazy' file when the
    # worker first asks for it (its D69), the entries after the first say so here, for every language.
    files = ends: [ "libraries.json" ] ++ lib.optionals (!none) (map (end: "libraries/*${end}") ends);
  }
