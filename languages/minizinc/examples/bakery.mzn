% One mixer, one oven, one table for the icing: in which order does
% the baker make the cakes, so that all are ready soonest?
% The output Drawing is the morning, better with each solution.
include "globals.mzn";
include "ide/vis.mzn";

enum Cake = { Bread, Tart, Muffins, Cheesecake };
enum Step = { Mix, Bake, Decorate };

array[Cake, Step] of int: minutes =
  [|              Mix: Bake: Decorate:
   | Bread:        25,   45,    5
   | Tart:         15,   30,   30
   | Muffins:      10,   20,   20
   | Cheesecake:   20,   60,   10
   |];

int: longest = sum(minutes);
array[Cake, Step] of var 0..longest: start;
var 0..longest: ready;

% A cake goes from step to step ...
constraint forall (c in Cake, s in Step where s != max(Step)) (
  start[c, s] + minutes[c, s] <= start[c, enum_next(s)]
);
% ... and each step has room for one cake at a time.
constraint forall (s in Step) (disjunctive(start[.., s], minutes[.., s]));
constraint ready = max (c in Cake) (start[c, Decorate] + minutes[c, Decorate]);

solve minimize ready;

output ["All is ready after \(ready) minutes.\n"];
output vis_gantt(
  array1d(start),
  array1d(minutes),
  ["\(s) the \(c)" | c in Cake, s in Step],
);
