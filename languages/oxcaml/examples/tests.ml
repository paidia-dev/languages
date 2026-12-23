(* Your code: the tests of the exercise are added after it. *)
let rec sum = function [] -> 0 | x :: rest -> x + sum rest
