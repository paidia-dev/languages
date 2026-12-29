-module(postage).
-export([main/0]).

%% What a letter costs, by its weight in grams. One weight was forgotten.
postage(Grams) when Grams < 20 -> 95;
postage(Grams) when Grams > 20, Grams =< 50 -> 110;
postage(Grams) when Grams > 50, Grams =< 500 -> 180.

main() ->
    io:format("12 g: ~p cents~n", [postage(12)]),
    io:format("80 g: ~p cents~n", [postage(80)]),
    io:format("20 g: ~p cents~n", [postage(20)]).
