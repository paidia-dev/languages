% Sudoku: the field Input has the clues, and a 0 for each empty
% square. The argument -a shows whether there is another solution.
include "globals.mzn";

set of int: N = 1..9;
array[N, N] of 0..9: clue;
array[N, N] of var N: cell;

constraint forall (r, c in N where clue[r, c] > 0) (cell[r, c] = clue[r, c]);

constraint forall (i in N) (
  alldifferent(cell[i, ..]) /\ alldifferent(cell[.., i])
);
constraint forall (r, c in {1, 4, 7}) (
  alldifferent(cell[r..r + 2, c..c + 2])
);

solve satisfy;

output [
  "\(cell[r, c])" ++
  if c = 9 then "\n" elseif c mod 3 = 0 then "  " else " " endif ++
  if c = 9 /\ r in {3, 6} then "\n" else "" endif
| r, c in N];
