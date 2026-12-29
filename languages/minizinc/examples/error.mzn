% How many pizzas for eleven friends, if a pizza has eight slices
% and everybody eats three? MiniZinc finds a mistake first: a
% division with `/' gives a number with a fraction, a `float'.
int: friends = 11;
int: slices = 3 * friends;

var int: pizzas = slices / 8;

% Rounded up, it is right:  (slices + 7) div 8

solve satisfy;

output ["\(pizzas) pizzas\n"];
