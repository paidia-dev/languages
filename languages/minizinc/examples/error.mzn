% MiniZinc checks the types before it solves: this model has an error.
var 1..10: x;
var bool: late;

constraint x + "three" = 8;
constraint late -> x > 5;

solve satisfy;
