# The package of a .NET language (csharp.nix, fsharp.nix), from the parts in ./default.nix:
#
#   import ./_dotnet/package.nix { inherit lib self cp; } { id; … }  ->  pkgs: args: package
#
# with a site's own arguments:
#
#   libraries   a list of published libraries: NuGet packages (`.nupkg` files by hash, or what
#               nixpkgs' `fetchNupkg` gives), single `.dll` files, or directories of them
#   sources     the site's own code by name, `{ shop = ./shop; }`: the files of the directory, or a
#               list of files, become the assembly `shop.dll`. F# compiles them in that order, a
#               directory's by name
#
# Both are compiled against and run with, as F#'s own core library is (`core`). An assembly that
# names something .NET's library for the browser lacks, or a package with machine code of its own,
# fails the build with its name.
{
  lib,
  self,
  cp,
}:
{
  id,
  extension,
  # What `sources` are compiled with: `csc` or `fsc`.
  compile,
  # F#'s own library, as a shell expression of the build; its documentation is beside it.
  core ? "",
  # The manifest's source. Its version is the language's; .NET's is added here.
  source,
  # Files of the package beside the common ones, as shell.
  files ? "",
}:
pkgs:
{
  libraries ? [ ],
  sources ? { },
}:
let
  packages = self.packages.${pkgs.stdenv.hostPlatform.system};
  inherit (packages) dotnet-runtime dotnet-tools dotnet-workers;

  # .NET takes the best of a package's frameworks; the browser is one that is newer than all of them.
  frameworks = lib.concatStringsSep " " (
    map (n: "net${toString n}.0") (lib.reverseList (lib.range 5 11))
    ++ [
      "netcoreapp3.1"
      "netcoreapp3.0"
      "netstandard2.1"
      "netcoreapp2.1"
      "netcoreapp2.0"
      "netstandard2.0"
    ]
    ++ map (n: "netstandard1.${toString n}") (lib.reverseList (lib.range 0 6))
  );

  added = pkgs.runCommand "playground-${id}-libraries" { nativeBuildInputs = [ pkgs.unzip ]; } ''
    source ${dotnet-tools}
    mkdir -p $out own
    refuse() { echo "error: libraries: $1" >&2; exit 1; }
    take() {
      cp --no-preserve=mode "$1" $out/
      if [ -e "''${1%.dll}.xml" ]; then cp --no-preserve=mode "''${1%.dll}.xml" $out/; fi
    }
    # A NuGet package, unpacked: the assemblies for the best framework it has.
    published() {
      local framework from name
      name=$(basename "$(ls "$1"/*.nuspec)" .nuspec)
      if [ -n "$(find "$1" -path '*/runtimes/*/native/*' -print -quit)" ]; then
        refuse "$name holds machine code (runtimes/*/native), which a browser cannot run"
      fi
      for framework in ${frameworks}; do
        from=$(find "$1/lib" -maxdepth 1 -iname "$framework" 2> /dev/null | head -n 1)
        if [ -n "$from" ]; then break; fi
      done
      if [ -z "$from" ]; then refuse "$name has no assemblies for .NET 11 (lib/net11.0 or an older one it can use)"; fi
      for file in "$from"/*.dll; do if [ -e "$file" ]; then take "$file"; fi; done
    }
    number=0
    for library in ${lib.escapeShellArgs (map (one: "${one}") libraries)}; do
      number=$((number + 1))
      if [[ $library == *.nupkg || $library == *.zip ]]; then
        mkdir unpacked$number
        unzip -q "$library" -d unpacked$number
        chmod -R u+rwX unpacked$number
        published unpacked$number
      elif [ -f "$library" ]; then
        cp --no-preserve=mode "$library" "own/$(stripHash "$library")"
        take "own/$(stripHash "$library")"
      else
        found=
        while read -r spec; do found=1; published "$(dirname "$spec")"; done < <(find -L "$library" -name '*.nuspec')
        if [ -z "$found" ]; then
          for file in "$library"/*.dll; do
            if [ -e "$file" ]; then take "$file"; found=1; fi
          done
        fi
        if [ -z "$found" ]; then refuse "$library holds no assembly (.dll) and no NuGet package"; fi
      fi
    done
    published=$out/*.dll
    ${lib.optionalString (core != "") "core_library=${core}"}
    ${lib.concatStrings (
      lib.mapAttrsToList (name: from: ''
        files=()
        ${
          if lib.isList from then
            "files=(${lib.escapeShellArgs (map (one: "${one}") from)})"
          else
            ''while read -r file; do files+=("$file"); done < <(find -L ${from} -name '*${extension}' | LC_ALL=C sort)''
        }
        if [ ''${#files[@]} = 0 ]; then echo "error: sources.${name}: no ${extension} files" >&2; exit 1; fi
        ${compile}-library $out/${name} ${lib.optionalString (core != "") "-r:$core_library"} \
          $(for one in $published; do if [ -e "$one" ]; then echo "-r:$one"; fi; done) "''${files[@]}" \
          || { echo "error: sources.${name} does not compile" >&2; exit 1; }
      '') sources
    )}
    if ls $out/*.dll > /dev/null 2>&1; then check-library ${
      lib.optionalString (core != "") "$core_library"
    } $out/*.dll; fi
  '';

  names = lib.optional (libraries != [ ] || sources != { }) added;

  src = pkgs.runCommand "playground-${id}-files" { } ''
    source ${dotnet-tools}
    mkdir -p $out/examples
    cp ${dotnet-workers}/{lsp,run,program,dotnet}.js ${dotnet-runtime}/* $out/
    cp ${dotnet-workers}/${id}/* $out/
    cp ${packages."${id}-compiler"}/* $out/
    cp ${packages."${id}-licenses"}/* $out/
    cp ${pkgs.writeText "config.json" (builtins.toJSON config)} $out/config.json
    cp ${../../../languages + "/${id}/examples"}/* $out/examples/
    pack $out/references $core/*.dll
    ${lib.optionalString (core != "") "core_library=${core}"}
    libraries=(${lib.optionalString (core != "") "$core_library"} ${
      lib.concatMapStrings (one: "${one}/*.dll") names
    })
    pack $out/libraries "''${libraries[@]}"
    texts=($core/*.xml ${lib.optionalString (core != "") "\${core_library%.dll}.xml"})
    for one in "''${libraries[@]}"; do
      if [ "$one" != "''${core_library:-}" ] && [ -e "''${one%.dll}.xml" ]; then texts+=("''${one%.dll}.xml"); fi
    done
    documentation $out/documentation "''${texts[@]}"
    ${files}
    (cd $out; ls *.[0-9]*.wasm | ${lib.getExe pkgs.jq} -nR '[inputs]' > packs.json)
  '';

  version = "${source.version}, .NET ${lib.getVersion dotnet-runtime}";
  config = {
    language = id;
    inherit version;
  };

  shared = [
    "dotnet.js"
    "dotnet.native.wasm"
    "compiler.*.wasm"
    "references.*.wasm"
    "libraries.*.wasm"
    "packs.json"
    "config.json"
  ];
  worker = name: serves: files: {
    id = name;
    serves = [ serves ];
    variants = [
      {
        runtime = "wasm";
        entry = "${name}.js";
        files = [ "${name}.js" ] ++ shared ++ files;
        policy = "wasm";
      }
    ];
  };
in
(cp.mkLanguage pkgs {
  inherit id src;
  source = {
    grammar.path = "${id}.tmLanguage.json";
    workers = [
      (worker "lsp" "lsp" [
        "documentation.1.json"
        "documentation.2.json"
      ])
      (worker "run" "outputs" [
        "program.js"
        "library.*.wasm"
      ])
    ];
  }
  // source
  // {
    inherit version;
    grammar = {
      path = "${id}.tmLanguage.json";
    }
    // source.grammar;
  };
})
# What a check reads of a build that must fail.
// {
  libraries = added;
}
