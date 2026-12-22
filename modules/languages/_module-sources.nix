# A site's own modules for a language that imports them by name (Koka, Effekt, Lua, Prolog; the
# framework's D70, "One engine shape"): `sources' maps a name to a file or a
# directory. A file is the module of that name. A directory's modules are
# named by their paths below it, `<name>/<path without the extension>', and a
# file beside the directory with its name and the extension (`my.kk' beside
# `my/') is the module `<name>' itself, so that a module and its submodules
# come from one name. A module that two of them give is an error.
#
# Called as `import ./_module-sources.nix { inherit lib; } "kk" sources':
# an attribute set from a module's name (`my/lib') to the file it comes from. A source is a path, or
# a flake's input or a part of one (`inputs.mine', `inputs.mine + "/src"').
{ lib }:
extension: sources:
let
  suffix = ".${extension}";
  isDirectory = path: builtins.readFileType path == "directory";

  modulesOf =
    name: source:
    let
      path = if builtins.isPath source then source else "${source}";
    in
    if isDirectory path then
      let
        below = lib.filter (file: lib.hasSuffix suffix (toString file)) (
          lib.filesystem.listFilesRecursive path
        );
        # A name of a module names no store path, though an input's file does.
        relative =
          file: builtins.unsafeDiscardStringContext (lib.removePrefix "${toString path}/" (toString file));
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
lib.foldl' (
  modules: name:
  let
    own = modulesOf name sources.${name};
    twice = lib.attrNames (lib.intersectAttrs own modules);
  in
  if twice == [ ] then
    modules // own
  else
    throw "paidia: ${name}: another of `sources' has the module ${lib.head twice} too, and a name means one"
) { } (lib.attrNames sources)
