%% SPDX-License-Identifier: MIT OR Apache-2.0
%%
%% What `playground' needs of Popcorn's BEAM: a request is a message from JavaScript
%% (`{wasm, _}'), and answers and output are messages to it (`wasm:send'). What OTP
%% and the emulator log goes where the program's errors go.
-module(playground_host).
-export([start/1, next/0, reply/2, write/2, spawn_options/0, run_options/0, load/3, unload/1, begin_run/1, end_run/1, log/2]).

%% The module that answers requests is the argument of `-run'.
start([Module]) ->
    Formatter = {logger_formatter, #{legacy_header => true, single_line => false}},
    ok = logger:add_handler(playground, ?MODULE, #{formatter => Formatter}),
    ok = logger:remove_handler(default),
    %% The library starts it at its first use, which would be in a run, and end with that.
    ok = timer:start(),
    {Server, Ref} = spawn_monitor(fun() -> receive go -> playground:serve(list_to_atom(Module)) end end),
    Server ! go,
    %% Registered by now, or gone.
    registered(Server, Ref),
    wasm:send(#{ready => true}).

registered(Server, Ref) ->
    receive
        {'DOWN', Ref, process, Server, Reason} -> error(Reason)
    after 0 ->
        case whereis(playground) of
            Server -> erlang:demonitor(Ref, [flush]);
            undefined -> erlang:yield(), registered(Server, Ref)
        end
    end.

%% A Stop that comes after its run's end is for nothing.
next() ->
    receive
        {wasm, <<"stop">>} -> next();
        {wasm, <<"halt">>} -> halt(0);
        {wasm, Json} when is_binary(Json) -> {json, Json}
    end.

reply(json, Json) -> wasm:send(#{answer => iolist_to_binary(Json)}).

write(Stream, Bytes) -> wasm:send(#{stream => Stream, bytes => base64:encode(Bytes)}).

spawn_options() -> [].
run_options() -> [].

%% A module of the library is found again once the program's of that name is gone.
load(Module, File, Beam) ->
    case code:which(Module) of
        Library when Library =:= preloaded; hd(Library) =:= $/ -> reserved;
        _ ->
            code:purge(Module),
            {module, Module} = code:load_binary(Module, File, Beam),
            ok
    end.
unload(Module) -> code:purge(Module), code:delete(Module), code:purge(Module).

begin_run(_) -> put(before, {persistent_term:get(), logger:get_primary_config()}), ok.

%% What the run logged and wrote to `standard_error' has been written: the emulator's
%% own reports pass through a process of the logger's.
end_run(_) ->
    try gen_server:call(logger_proxy, get_ref, 1000) catch _:_ -> ok end,
    io:put_chars(standard_error, []),
    io:put_chars(user, []),
    %% The next run is without the persistent terms and the logger's settings of this one.
    {Terms, Primary} = erase(before),
    lists:foreach(fun persistent_term:erase/1, [K || {K, _} <- persistent_term:get(), not lists:keymember(K, 1, Terms)]),
    logger:set_primary_config(Primary).

log(Event, #{formatter := {Module, Config}}) ->
    write(stderr, unicode:characters_to_binary(Module:format(Event, Config))).
