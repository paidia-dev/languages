# A site's own modules for a language that imports them by name (Koka,
# Effekt; the framework's docs/decisions/D70.md, "One engine shape"): `sources' maps a name to a file or a
# directory. A file is the module of that name. A directory's modules are
# named by their paths below it, `<name>/<path without the extension>', and a
# file beside the directory with its name and the extension (`my.kk' beside
# `my/') is the module `<name>' itself, so that a module and its submodules
# come from one name.
#
# Called as `import ./_module-sources.nix { inherit lib; } "kk" sources':
# an attribute set from a module's name (`my/lib') to the file it comes from.
{ lib }:
extension: sources:
let
  suffix = ".${extension}";
  isDirectory = path: builtins.readFileType path == "directory";

  modulesOf =
    name: path:
    if isDirectory path then
      let
        below = lib.filter (file: lib.hasSuffix suffix (toString file)) (
          lib.filesystem.listFilesRecursive path
        );
        relative = file: lib.removePrefix "${toString path}/" (toString file);
        beside = path + suffix;
      in
      lib.listToAttrs (
        map (file: {
          name = "${name}/${lib.removeSuffix suffix (relative file)}";
          value = file;
        }) below
      )
      // lib.optionalAttrs (builtins.pathExists beside) { ${name} = beside; }
    else
      { ${name} = path; };
in
lib.foldl' (modules: name: modules // modulesOf name sources.${name}) { } (lib.attrNames sources)
