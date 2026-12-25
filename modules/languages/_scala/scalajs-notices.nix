# Scala.js's licence and notice, which its linker leaves out of what it writes: for the Scala package
# (scala.nix) and for Effekt's compiler (effekt.nix), both linked by 1.22.0.
{ pkgs }:
{
  license = pkgs.fetchurl {
    url = "https://raw.githubusercontent.com/scala-js/scala-js/v1.22.0/LICENSE";
    hash = "sha256-VoCDwOU7GMsnkngAY/rMTDxQwE2yM0cVVXmkjLFRncc=";
  };
  notice = pkgs.fetchurl {
    url = "https://raw.githubusercontent.com/scala-js/scala-js/v1.22.0/NOTICE";
    hash = "sha256-zATEPe9bbr1pvS0I1MHKO8Q9EwnYzsnDFMCemhEkf+A=";
  };
}
