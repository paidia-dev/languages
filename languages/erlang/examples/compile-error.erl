-module(greeting).
-export([main/0]).

main() ->
    Name = "Erlang",
    io:format("Hello, ~s!~n", [Nmae]),
    lenght(Name).
