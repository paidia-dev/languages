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
    brackets = [
      [
        "{"
        "}"
      ]
      [
        "["
        "]"
      ]
      [
        "("
        ")"
      ]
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
      name = "A definition and Compute";
      path = "examples/hello.v";
      expected = "examples/hello.expected";
    }
    {
      name = "A proof by induction";
      path = "examples/induction.v";
      expected = "examples/induction.expected";
    }
    {
      name = "A proof that fails";
      path = "examples/error.v";
      expected = "examples/error.expected";
      status = "error";
    }
  ];
}
