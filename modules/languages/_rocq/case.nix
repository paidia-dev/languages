# What `checks.rocq-libraries' and `checks.rocq-server-libraries' ask of a package (./../_libraries-check.nix,
# L61): the record library, one that nixpkgs does not have, a theory of the site's own that uses the
# first, and a document that uses all three.
{ lib }:
{
  language,
  engine,
  # What `libraries' has, `coq-record-update' in nixpkgs.
  published,
  # What the page is told that there is.
  roots,
}:
{
  inherit language;
  package = engine {
    # The second as a source of its author's: nixpkgs does not have it.
    libraries = [
      published
      ../../../languages/rocq/fixtures/swap
    ];
    sources.Mine = ../../../languages/rocq/fixtures/Mine;
  };
  program = ''
    From RecordUpdate Require Import RecordSet.
    Import RecordSetNotations.
    From Mine Require Import Greeting.
    From Swap Require Import Pairs.

    Definition hello := {| times := 1; loud := false |}.
    Compute times (again hello).
    Compute loud (hello <| loud := true |>).
    Check again_more.
    Compute swap (1, true).
  '';
  prints = ''
         = 2
         : nat
         = true
         : bool
    again_more
         : forall g : greeting, times g < times (again g)
         = (true, 1)
         : bool * nat
  '';
  hover."again hello" = "greeting -> greeting";
  completion."From Mine Require Import Gr" = "Greeting";
  missing = {
    program = "From Nothere Require Import Nothing.\n";
    message = "This playground has ${lib.concatStringsSep ", " roots}.";
  };
}
