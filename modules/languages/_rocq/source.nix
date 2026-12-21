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
    indentUnit = "  ";
    wordChars = "'";
  };
  # Either output's first answer waits for the libraries the document requires, up to 120 s: all of
  # MathComp took 44 s on a busy machine (rocq-server.nix).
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
