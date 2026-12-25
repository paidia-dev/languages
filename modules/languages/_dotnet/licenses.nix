# The notices that travel with a .NET package (modules/languages/csharp.nix, fsharp.nix), as a
# directory:
#
#   dotnet.LICENSE, dotnet.THIRD-PARTY-NOTICES   the runtime and the class library, with what they
#                                                are made of: ICU, zlib-ng, Brotli, Zstandard and
#                                                others, and the Internet Society's notice of
#                                                RFC 3492
#   emscripten.LICENSE, compiler-rt.LICENSE      what Emscripten put into the runtime: its own library,
#                                                and LLVM's (libc++, libc++abi, compiler-rt)
#   musl.LICENSE                                 its C library (_musl.nix)
#   roslyn.LICENSE, roslyn.THIRD-PARTY-NOTICES,
#   humanizer.LICENSE                            the C# compiler and its services
#   fsharp.LICENSE, python.LICENSE               the F# compiler and its library, one function of
#                                                which is taken from Python's
#   ilspy.LICENSE                                the disassembler
{
  pkgs,
  dotnet,
  language,
}:
let
  fetch =
    name: url: hash:
    pkgs.fetchurl { inherit name url hash; };
  # The source of the SDK that nixpkgs builds, which its output does not hold.
  of =
    name: path: hash:
    fetch name "https://raw.githubusercontent.com/dotnet/dotnet/v${dotnet.sdk.version}/src/${path}"
      hash;
  texts = {
    csharp = ''
      cp ${
        of "roslyn.LICENSE" "roslyn/License.txt" "sha256-rkjfEaM13BphX0+Ti2nLpzvPRIXE+Xr0mzjvsPIWNTs="
      } $out/roslyn.LICENSE
      cp ${
        of "roslyn.THIRD-PARTY-NOTICES" "roslyn/THIRD-PARTY-NOTICES.txt"
          "sha256-mHlAc2LGI8oq9dBGClVtJaL6GvuqZTBweWP8cWYQLU0="
      } $out/roslyn.THIRD-PARTY-NOTICES
      grep -q '^Humanizer.Core 2.14.1' $out/roslyn.THIRD-PARTY-NOTICES || { echo "another Humanizer: move its licence" >&2; exit 1; }
      cp ${
        fetch "humanizer.LICENSE" "https://raw.githubusercontent.com/Humanizr/Humanizer/v2.14.1/LICENSE"
          "sha256-4k7H8u6lxfSz4sCDCBCbqZtJtLVup/8OChePK91LvOg="
      } $out/humanizer.LICENSE
    '';
    fsharp = ''
      cp ${
        of "fsharp.LICENSE" "fsharp/License.txt" "sha256-SA1CD9OIo84M7Lc9ea7j8C9w/uBg6V9HJ7EzX+/zMgE="
      } $out/fsharp.LICENSE
      cp ${pkgs.python3}/lib/python3.*/LICENSE.txt $out/python.LICENSE
    '';
  };
in
pkgs.runCommand "${language}-licenses" { } ''
  mkdir $out
  cp ${dotnet.unpacked}/LICENSE.TXT $out/dotnet.LICENSE
  cp ${dotnet.unpacked}/THIRD-PARTY-NOTICES.TXT $out/dotnet.THIRD-PARTY-NOTICES
  grep -q 'License notice for RFC 3492' $out/dotnet.THIRD-PARTY-NOTICES
  cp ${pkgs.emscripten}/share/emscripten/LICENSE $out/emscripten.LICENSE
  cp ${pkgs.emscripten}/share/emscripten/system/lib/compiler-rt/LICENSE.TXT $out/compiler-rt.LICENSE
  cp ${(import ../_musl.nix { inherit pkgs; }).emscripten} $out/musl.LICENSE
  cp ${
    fetch "ilspy.LICENSE"
      "https://raw.githubusercontent.com/icsharpcode/ILSpy/v${pkgs.ilspycmd.version}/LICENSE"
      "sha256-VSf+gCNHdA2o7CtRDP+k0ik5x/B3OuNCqFouK2Tko0s="
  } $out/ilspy.LICENSE
  ${texts.${language}}
''
