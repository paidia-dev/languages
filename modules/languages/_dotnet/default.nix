# What the C# and F# packages share (csharp.nix, fsharp.nix; docs/plan.md L53):
#
#   import ./_dotnet { inherit pkgs; nodejs = config.nodejs; }  ->  {
#     sdk          .NET's SDK, which nixpkgs builds from source: the compilers, the reference
#                  assemblies and their documentation, ILLink, and F#'s core library
#     tools        a shell script a build sources: `csc`, `fsc`, `illink`, `patch-library`,
#                  `check-library`, `documentation` and `pack`
#     native       the same with `native`, which runs a program with the SDK
#     host         Playground.dll, the part of a run inside the runtime (languages/_dotnet/host);
#                  Patch.dll, which wires it into the library, and Check.dll, which checks a site's
#                  own assemblies (languages/_dotnet/patch)
#     fsharp-core  FSharp.Core.dll and its documentation, from the SDK
#     runtime      dotnet.native.wasm and library.wasm: the runtime, and the whole class library
#                  with ICU's data
#     compiler     name: args: compiler.wasm, a server (languages/<id>/server) with its compiler,
#                  cut to what the server reaches
#     unpacked     Microsoft's runtime pack (below), with its licence texts for ./licenses.nix
#   }
#
# .NET for WebAssembly is Microsoft's own build: nixpkgs builds .NET for the systems it runs on
# and not the browser's runtime. It is the runtime pack `Microsoft.NETCore.App.Runtime.Mono.
# browser-wasm` from NuGet, by hash: Mono's interpreter, one thread, and the class library. Its
# version is a patch release of the SDK's.
#
# Two changes to it:
#   - `native.ts` repairs one fault of the interpreter, after which optimized code jumped to the
#     start of its method.
#   - `Patch.cs` turns methods of the class library that would wait for another thread, or call
#     the browser, to the host's.
{ pkgs, nodejs }:
let
  inherit (pkgs) lib;

  sources = ../../../languages;
  root = sources + "/_dotnet";

  sdk = pkgs.dotnetCorePackages.sdk_11_0.unwrapped;
  # The version of its packs and of the runtime in it.
  release = sdk.runtime.version;

  runtimeVersion = "11.0.1";
  pack = pkgs.fetchurl {
    name = "microsoft.netcore.app.runtime.mono.browser-wasm.${runtimeVersion}.nupkg";
    url = "https://api.nuget.org/v3-flatcontainer/microsoft.netcore.app.runtime.mono.browser-wasm/${runtimeVersion}/microsoft.netcore.app.runtime.mono.browser-wasm.${runtimeVersion}.nupkg";
    hash = "sha256-Ur2YJWNi7cBMFo7/cWvs4MTFiXfmsQmUp4RvpCSTouo=";
  };
  unpacked = pkgs.runCommand "dotnet-browser-wasm-${runtimeVersion}" { } ''
    mkdir $out
    cd $out
    ${lib.getExe pkgs.unzip} -q ${pack} 'runtimes/*' LICENSE.TXT THIRD-PARTY-NOTICES.TXT
    mv runtimes/browser-wasm/* .
    rm -r runtimes native/{include,src} native/*.a
    mv native/System.Private.CoreLib.dll lib/net11.0/
  '';

  illink = pkgs.runCommand "dotnet-illink" { } ''
    mkdir $out
    cd $out
    ${lib.getExe pkgs.unzip} -q ${sdk}/share/dotnet/library-packs/Microsoft.NET.ILLink.Tasks.${release}.nupkg
  '';

  # The commands without the host's own.
  base = pkgs.writeText "dotnet-base.sh" ''
    export HOME=$TMPDIR/home DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1
    mkdir -p $HOME
    sdk=${sdk}/share/dotnet
    bin=$sdk/sdk/${sdk.version}
    references=$sdk/packs/Microsoft.NETCore.App.Ref/${release}
    core=$references/ref/net11.0
    # -r: for each assembly named.
    refer() { for file; do echo "-r:$file"; done; }
    usings=$TMPDIR/usings.cs
    # An executable of the build's own.
    program() {
      local out=$1; shift
      cp --no-clobber ${illink}/tools/net/Mono.Cecil.dll "$(dirname "$out")/"
      csc -target:exe "-out:$out" -r:${illink}/tools/net/Mono.Cecil.dll "$@"
      runs "$out"
    }
    runs() { echo '{"runtimeOptions":{"tfm":"net11.0","framework":{"name":"Microsoft.NETCore.App","version":"${release}"}}}' > "''${1%.dll}.runtimeconfig.json"; }
    # What a project's `ImplicitUsings` gives.
    cat > $usings <<'EOF'
    global using System; global using System.Collections.Generic; global using System.IO; global using System.Linq;
    global using System.Net.Http; global using System.Threading; global using System.Threading.Tasks;
    EOF
    csc() {
      $sdk/dotnet $bin/Roslyn/bincore/csc.dll -nologo -noconfig -nostdlib -langversion:latest \
        -nullable:enable -optimize -deterministic -unsafe -nowarn:CA1416 -warnaserror- \
        $(refer $core/*.dll) $(for one in $references/analyzers/dotnet/cs/*.dll; do echo "-analyzer:$one"; done) \
        $usings "$@"
    }
    fsc() {
      $sdk/dotnet $bin/FSharp/fsc.dll --nologo --noframework --targetprofile:netcore --optimize+ \
        --deterministic+ --debug- $(refer $core/*.dll) "$@"
    }
    illink() { $sdk/dotnet ${illink}/tools/net/illink.dll "$@"; }
    pack() { ${lib.getExe nodejs} ${scripts}/pack-files.ts "$@"; }
    documentation() { ${lib.getExe nodejs} ${scripts}/documentation.ts "$@"; }
  '';

  tools = pkgs.writeText "dotnet-tools.sh" ''
    source ${base}
    patch-library() { $sdk/dotnet ${host}/Patch.dll "$@"; }
    # The site's own code as a library: `csc-library <out without .dll> <option or file>...`.
    csc-library() { local out=$1; shift; csc -target:library "-out:$out.dll" "-doc:$out.xml" -nowarn:CS1591 "$@"; }
    fsc-library() { local out=$1; shift; fsc --target:library "--out:$out.dll" "--doc:$out.xml" "$@"; }
    check-library() { $sdk/dotnet ${host}/Check.dll ${unpacked}/lib/net11.0 "$@"; }
  '';

  native = pkgs.writeText "dotnet-native.sh" ''
    source ${tools}
    # What the SDK itself makes of a program: `native <out-dir> <file> [<argument>...]` compiles it as
    # `dotnet run` does, runs it on the standard input, and writes <name>.out, <name>.err and
    # <name>.code.
    native() {
      local out=$1 file=$2 name kind=''${2##*.} at; shift 2
      name=$(basename "$file" .$kind)
      at=$TMPDIR/native/$name
      rm -rf "$at"; mkdir -p "$at" "$out"
      cp --no-preserve=mode "$file" $at/Program.$kind
      local symbols="DEBUG;TRACE;NET;NET11_0;NETCOREAPP"
      for version in 5 6 7 8 9 10 11; do symbols="$symbols;NET''${version}_0_OR_GREATER"; done
      if [ $kind = cs ]; then
        (cd $at; csc -target:exe -out:Program.dll -optimize- -debug:portable "-define:$symbols" Program.cs) || return 1
      else
        cp --no-preserve=mode ${fsharp-core}/FSharp.Core.dll $at/
        (cd $at; fsc --target:exe --out:Program.dll --optimize- --tailcalls- --debug:portable \
          $(for one in ''${symbols//;/ }; do echo "--define:$one"; done) -r:FSharp.Core.dll Program.fs) || return 1
      fi
      runs $at/Program.dll
      local code=0
      LANG=en_US.UTF-8 LD_LIBRARY_PATH=${lib.getLib pkgs.icu72}/lib TZDIR=${pkgs.tzdata}/share/zoneinfo \
        DOTNET_SYSTEM_CONSOLE_ALLOW_ANSI_COLOR_REDIRECTION=1 \
        timeout 60 $sdk/dotnet $at/Program.dll "$@" > "$out/$name.out" 2> "$out/$name.err" || code=$?
      echo $code > "$out/$name.code"
      # The places in the program alone: FSharp.Core's own name the machine that built it. And
      # `timeout' has a line of its own for a program that aborts.
      sed -i "s#$at/##; s# in /build/[^ ]*:line [0-9]*##; /^timeout: the monitored command dumped core$/d" \
        "$out/$name.err" "$out/$name.out"
    }
  '';

  fsharp-core = pkgs.runCommand "fsharp-core" { nativeBuildInputs = [ pkgs.unzip ]; } ''
    mkdir $out
    unzip -q ${sdk}/share/dotnet/sdk/${sdk.version}/FSharp/library-packs/FSharp.Core.*.nupkg \
      'lib/netstandard2.1/FSharp.Core.*'
    cp lib/netstandard2.1/FSharp.Core.{dll,xml} $out/
  '';

  scripts = lib.fileset.toSource {
    inherit root;
    fileset = lib.fileset.unions [
      (root + "/pack.ts")
      (root + "/pack-files.ts")
      (root + "/documentation.ts")
      (root + "/patch/native.ts")
    ];
  };

  host = pkgs.runCommand "dotnet-host" { } ''
    source ${base}
    mkdir $out
    cp ${illink}/tools/net/Mono.Cecil.dll $out/
    csc -target:library -out:$out/Playground.dll ${root + "/host"}/*.cs
    for tool in Patch Check; do program $out/$tool.dll ${root + "/patch"}/$tool.cs; done
  '';

  runtime = pkgs.runCommand "dotnet-runtime-${runtimeVersion}" { } ''
    source ${tools}
    mkdir $out library
    node=${lib.getExe nodejs}
    $node ${scripts}/patch/native.ts ${unpacked}/native/dotnet.native.wasm \
      ${unpacked}/native/dotnet.native.js.symbols $out/dotnet.native.wasm
    cp --no-preserve=mode ${unpacked}/lib/net11.0/*.dll library/
    patch-library ${host}/Playground.dll ${unpacked}/lib/net11.0 patched
    cp patched/*.dll ${host}/Playground.dll ${unpacked}/native/icudt.dat library/
    pack $out/library.wasm library/*
  '';

  # A compiler's files never run a reader's program, so they are cut to what the server reaches. The
  # library a program runs on is whole: what is cut there would be missing at run time.
  compiler =
    name:
    {
      # Builds Server.dll, and names in `libraries` the assemblies it needs.
      build,
      flags ? "",
      # Adds files to `pack`, the directory that is packed.
      finish ? "",
    }:
    pkgs.runCommand "${name}-compiler" { } ''
      source ${tools}
      shared=${root + "/server"}
      host=${host}
      ${build}
      illink -a Server library -reference Server.dll $(for one in $libraries; do echo "-reference $one"; done) \
        -x ${root + "/host/trim.xml"} -a Playground library -reference ${host}/Playground.dll \
        -d ${unpacked}/lib/net11.0 --action link --trim-mode link --nowarn 'IL2026;IL2104' --singlewarn \
        --feature System.Globalization.Invariant true \
        --feature System.Diagnostics.Debugger.IsSupported false \
        --feature System.Diagnostics.Tracing.EventSource.IsSupported false \
        --feature System.Resources.UseSystemResourceKeys false ${flags} -out linked
      # The compilers' messages in other languages.
      rm -rf linked/??  linked/??-*
      patch-library linked/Playground.dll linked patched trimmed
      mkdir files $out
      cp linked/*.dll files/
      cp patched/*.dll files/
      ${finish}
      pack $out/compiler.wasm files/*
    '';
in
{
  inherit
    compiler
    fsharp-core
    host
    native
    nodejs
    runtime
    runtimeVersion
    sdk
    tools
    unpacked
    ;
}
