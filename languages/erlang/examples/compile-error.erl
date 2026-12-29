-module(timer_for_eggs).
-export([main/0]).

%% Two slips of the finger, and the compiler finds both.
main() ->
    Minutes = #{soft => 4, medium => 7, hard => 10},
    Wish = medium,
    io:format("~p: ~p minutes~n", [Wish, maps:get(Wihs, Minutes)]),
    coutn(maps:get(Wish, Minutes)).
