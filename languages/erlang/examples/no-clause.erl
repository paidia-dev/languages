-module(area).
-export([main/0]).

area({square, A}) -> A * A;
area({circle, R}) -> math:pi() * R * R.

main() ->
    io:format("~.2f~n", [area({circle, 2})]),
    Shape = hd([{triangle, 3, 4, 5}]),
    io:format("~p~n", [area(Shape)]).
