-module(lists_example).
-export([main/0]).

%% Quicksort: the elements before and after a pivot, by list comprehensions.
sort([]) -> [];
sort([Pivot | Rest]) ->
    sort([X || X <- Rest, X < Pivot]) ++ [Pivot] ++ sort([X || X <- Rest, X >= Pivot]).

main() ->
    Numbers = [31, 4, 15, 9, 26, 5],
    io:format("~p~n", [sort(Numbers)]),
    Squares = lists:map(fun(X) -> X * X end, lists:seq(1, 10)),
    io:format("~p, sum ~p~n", [Squares, lists:sum(Squares)]),
    Ages = #{ada => 36, alan => 41},
    io:format("~p~n", [Ages#{grace => 85}]).
