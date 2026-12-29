% The shortest way through a town: which streets does it take?
% The output Drawing shows the whole map, in which the way stands out.
include "globals.mzn";
include "ide/vis.mzn";

enum Place = { Home, School, Park, Shop, Library, Station };
int: streets = 9;
array[1..streets] of Place: from =
  [Home, Home, School, School, Park, Park, Shop, Shop, Library];
array[1..streets] of Place: to =
  [School, Park, Shop, Park, Shop, Library, Library, Station, Station];
array[1..streets] of int: minutes = [4, 9, 3, 5, 2, 4, 6, 5, 4];

array[Place] of var bool: passed;
array[1..streets] of var bool: taken;
var 0..sum(minutes): total;
constraint bounded_path(from, to, minutes, Home, Station, passed, taken, total);

solve minimize total;

output ["\(total) minutes, past \([p | p in Place where fix(passed[p])])\n"];
output vis_graph_highlight(
  [p: "\(p)" | p in Place],
  from,
  to,
  ["\(m) min" | m in minutes],
  passed,
  taken,
);
