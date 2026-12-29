# What the two Rocq packages' manifests share (rocq.nix, rocq-server.nix): how the page's editor
# treats Rocq, the outputs, and the examples every Rocq runs (languages/rocq/examples).
{ lib }:
{
  extensions = [ ".v" ];
  grammar = {
    scopeName = "source.coq";
    path = "rocq.tmLanguage.json";
  };
  editor = {
    comments.block = [
      "(*"
      "*)"
    ];
    indentAfter = [
      ":="
      "=>"
      "then"
      "else"
      "Proof."
    ];
    indentUnit = "  ";
    wordChars = "'";
  };
  outputs = lib.importJSON ../../../languages/rocq/outputs.json;
  examples = [
    {
      name = "How many handshakes";
      path = "examples/induction.v";
      expected = "examples/induction.expected";
    }
    {
      name = "Sorting that is proved right";
      path = "examples/sort.v";
      expected = "examples/sort.expected";
    }
    {
      name = "Five less and five more: a proof that fails";
      path = "examples/error.v";
      expected = "examples/error.expected";
      status = "error";
    }
    ((import ../_tests.nix).example "v")
  ];
}
