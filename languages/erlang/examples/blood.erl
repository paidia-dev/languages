%% Whose blood can help whom? A blood group is a list of what sits on the
%% red cells. The patient must know all of it: D -- P leaves nothing.
-module(blood).
-export([main/0]).

groups() ->
    [{"O-", []}, {"O+", [rh]}, {"A-", [a]}, {"A+", [a, rh]},
     {"B-", [b]}, {"B+", [b, rh]}, {"AB-", [a, b]}, {"AB+", [a, b, rh]}].

main() ->
    Names = [Name || {Name, _} <- groups()],
    io:format("Rows give, columns take:~n~n"),
    io:format("    ~s~n", [[io_lib:format("~-4s", [Name]) || Name <- Names]]),
    [begin
         Row = [mark(Donor -- Patient) || {_, Patient} <- groups()],
         io:format("~-4s~ts~n", [Name, Row])
     end || {Name, Donor} <- groups()].

mark([]) -> "●   ";
mark(_) -> "·   ".
