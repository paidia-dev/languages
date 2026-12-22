% Colour the states of Australia so that no two neighbours have the same colour.
enum State = { WA, NT, SA, Q, NSW, V, T };
enum Colour = { Red, Green, Blue };

array[State] of var Colour: colour;

constraint forall (pair in [
  (WA, NT), (WA, SA), (NT, SA), (NT, Q), (SA, Q),
  (SA, NSW), (SA, V), (Q, NSW), (NSW, V),
]) (
  colour[pair.1] != colour[pair.2]
);

solve satisfy;

output ["\(s): \(colour[s])\n" | s in State];
