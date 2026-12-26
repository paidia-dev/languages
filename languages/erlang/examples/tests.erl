%% Your code: Check runs the exercise's tests on it.
-module(total).
-export([main/1, total/1]).

total([]) -> 0;
total([First | Rest]) -> First + total(Rest).

main(_) ->
    io:format("~p~n", [total([1, 2, 3])]).
