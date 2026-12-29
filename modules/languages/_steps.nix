# The output `steps' of a language: what a program holds after each step, as lists, and as its part `diagram' drawn as
# memory cells (the framework's D271):
#
#   output { timeoutMs, kinds ? [ ], ... }    the output. `kinds' are those that a step has beside texts and states;
#                                             anything else, such as `takes', is the output's as it is
#   groups                                    the drawing's own tab, which stands before the one of the lists
let
  diagram = {
    id = "diagram";
    title = "Diagram";
  };
in
{
  output =
    {
      kinds ? [ ],
      ...
    }@given:
    let
      all = [
        "text/x-ansi"
        "text/plain"
        "application/vnd.playground.state+json"
        "application/vnd.playground.trace+json"
      ]
      ++ kinds;
    in
    given
    // {
      id = "steps";
      title = "Steps";
      triggers = [ "demand" ];
      kinds = all;
      parts = [
        (
          diagram
          // {
            view = "cells";
            kinds = all;
          }
        )
      ];
    };

  groups = [ (diagram // { shows = [ "steps.${diagram.id}" ]; }) ];
}
