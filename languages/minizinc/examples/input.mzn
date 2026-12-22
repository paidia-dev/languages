% The data of a model stand apart from it: here they come from the field Input,
% in MiniZinc's notation or as JSON. The field Arguments takes MiniZinc's own
% options: -a for all solutions, --solver chuffed, --statistics.
opt int: queens;              % `opt': the data may leave it out
int: n = queens default 8;
array[1..n] of var 1..n: row; % the row of the queen in each column

include "alldifferent.mzn";
constraint alldifferent(row);
constraint alldifferent([row[c] + c | c in 1..n]);
constraint alldifferent([row[c] - c | c in 1..n]);

solve satisfy;

output [
  if fix(row[c]) = r then "Q " else ". " endif ++
  if c = n then "\n" else "" endif
| r, c in 1..n];
