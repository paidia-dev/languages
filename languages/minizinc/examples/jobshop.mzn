% Three jobs, each a sequence of steps on machines that do one thing at a time:
% when does each step start, for all to be done as early as possible?
% The output Drawing shows each solution, better and better.
include "globals.mzn";
include "ide/vis.mzn";

int: jobs = 3;
int: steps = 3;
array[1..jobs, 1..steps] of int: machine =
  [| 1, 2, 3
   | 1, 3, 2
   | 2, 3, 1
   |];
array[1..jobs, 1..steps] of int: duration =
  [| 3, 2, 2
   | 2, 1, 4
   | 4, 3, 2
   |];
int: horizon = sum(duration);

array[1..jobs, 1..steps] of var 0..horizon: start;
var 0..horizon: end;
constraint end = max (j in 1..jobs) (start[j, steps] + duration[j, steps]);

constraint forall (j in 1..jobs, s in 1..steps - 1) (
  start[j, s] + duration[j, s] <= start[j, s + 1]
);

constraint forall (m in 1..3) (
  let { set of int: here = { (j - 1) * steps + s | j in 1..jobs, s in 1..steps where machine[j, s] = m } } in
  disjunctive([array1d(start)[k] | k in here], [array1d(duration)[k] | k in here])
);

solve :: int_search(start, smallest, indomain_min) minimize end;

output vis_gantt(
  array1d(start),
  array1d(duration),
  ["job \(j), machine \(machine[j, s])" | j in 1..jobs, s in 1..steps],
);
