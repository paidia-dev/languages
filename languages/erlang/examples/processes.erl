-module(counter).
-export([main/0]).

%% A process that keeps a number: its state is the argument of its loop.
loop(N) ->
    receive
        {add, K} -> loop(N + K);
        {get, From} -> From ! {count, N}, loop(N);
        stop -> ok
    end.

main() ->
    Counter = spawn(fun() -> loop(0) end),
    Main = self(),
    %% Ten processes add to it at once.
    [spawn(fun() -> Counter ! {add, K}, Main ! done end) || K <- lists:seq(1, 10)],
    [receive done -> ok end || _ <- lists:seq(1, 10)],
    Counter ! {get, self()},
    receive {count, N} -> io:format("The counter is at ~p.~n", [N]) end,
    %% A monitor says how a process ended.
    Ref = monitor(process, Counter),
    Counter ! stop,
    receive {'DOWN', Ref, process, _, Reason} -> io:format("It ended: ~p.~n", [Reason]) end.
