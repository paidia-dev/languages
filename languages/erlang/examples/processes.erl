%% A telephone exchange. Each call
%% is a process: one crashes, and
%% the others do not notice. Erlang
%% was made for it.
-module(exchange).
-export([main/0]).

call(_, _, 0) -> done;
call(Exchange, Name, Minutes) ->
    timer:sleep(20),
    Exchange ! {talking, self()},
    [exit(broken_line) || Name =:= "Cleo", Minutes < 5],
    call(Exchange, Name, Minutes - 1).

listen(Calls) when map_size(Calls) =:= 0 -> done;
listen(Calls) ->
    receive
        {talking, Pid} ->
            #{Pid := {Name, Bar}} = Calls,
            listen(Calls#{Pid := {Name, [$■ | Bar]}});
        {'DOWN', _, process, Pid, Reason} ->
            {{Name, Bar}, Others} = maps:take(Pid, Calls),
            io:format("~-5s~ts ~p~n", [Name, Bar, Reason]),
            listen(Others)
    end.

main() ->
    Me = self(),
    Start = fun({Name, Minutes}) ->
        {Pid, _} = spawn_monitor(fun() -> call(Me, Name, Minutes) end),
        {Pid, {Name, []}}
    end,
    Calls = [{"Ada", 3}, {"Ben", 14}, {"Cleo", 9}, {"Dan", 21}],
    listen(maps:from_list(lists:map(Start, Calls))).
