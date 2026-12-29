% Boxes in a van that is 8 wide, none turned and none on another: how short can the load be?
% The output Drawing shows each solution, from above.
include "globals.mzn";
include "ide/vis.mzn";

enum Box = { Books, Lamp, Plates, Shoes, Tools, Toys, Tent };
array[Box] of int: width = [3, 2, 4, 3, 2, 5, 2];
array[Box] of int: depth = [2, 4, 3, 2, 3, 2, 5];
int: van = 8;

array[Box] of var 0..van: x;
array[Box] of var 0..sum(depth): y;
var 0..sum(depth): length;

constraint forall (b in Box) (x[b] + width[b] <= van /\ y[b] + depth[b] <= length);
constraint diffn(x, y, width, depth);

solve :: int_search(y ++ x, input_order, indomain_min) minimize length;

array[Box] of int: zero = [0 | b in Box];
output vis_geost_2d(zero, zero, width, depth, [b: {b} | b in Box], x, y, [b: b | b in Box]);
