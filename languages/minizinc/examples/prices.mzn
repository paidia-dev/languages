% Four things cost 7.11 together. The shopkeeper multiplied the
% prices by mistake, and also got 7.11. What does each one cost?
int: total = 711;   % in cents: try 675, 684 or 720

array[1..4] of var 1..total: price;

constraint sum(price) = total;
constraint product(price) = total * 100 * 100 * 100;

% The cheapest one first, so that each answer comes once.
constraint increasing(price);
include "increasing.mzn";

solve satisfy;

output [show_float(4, 2, price[i] / 100) ++ "\n" | i in 1..4];
