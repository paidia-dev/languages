# The names in nixpkgs' `lib' and in each part of it, with the type and the place of each
# (./names-gen.ts). A name that throws has the type "".
let
  lib = import <nixpkgs/lib>;
  typeOf =
    value:
    let
      tried = builtins.tryEval (builtins.typeOf value);
    in
    if tried.success then tried.value else "";
  names =
    set:
    builtins.mapAttrs (name: value: {
      type = typeOf value;
      at = builtins.unsafeGetAttrPos name set;
    }) set;
  isPart =
    name:
    typeOf lib.${name} == "set"
    && !(lib.${name} ? _type)
    && !builtins.elem name [
      "lib"
      "maintainers"
      "teams"
    ];
in
{
  "" = names lib;
}
// builtins.listToAttrs (
  map (name: {
    inherit name;
    value = names lib.${name};
  }) (builtins.filter isPart (builtins.attrNames lib))
)
