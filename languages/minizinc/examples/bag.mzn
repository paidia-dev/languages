% Which things go into the bag? Each solution found is better than the one before.
% The output Optimisation has them all, Solution the best one.
enum Item = { Tent, Stove, Lamp, Rope, Book, Camera, Water };
array[Item] of int: weight = [28, 14, 5, 11, 7, 9, 20];
array[Item] of int: value = [60, 35, 12, 18, 9, 30, 55];
int: capacity = 60;

var set of Item: packed;
var int: load = sum (i in packed) (weight[i]);
var int: worth = sum (i in packed) (value[i]);

constraint load <= capacity;

solve maximize worth;

output ["\(packed): worth \(worth), weight \(load) of \(capacity)\n"];
