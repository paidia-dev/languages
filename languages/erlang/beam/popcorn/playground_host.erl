%% SPDX-License-Identifier: MIT OR Apache-2.0
%%
%% What `playground' needs of Popcorn's BEAM: a request is a message from JavaScript
%% (`{wasm, _}'), and answers and output are messages to it (`wasm:send'). What OTP
%% and the emulator log goes where the program's errors go. An answer says whether the
%% program left the virtual machine as it was: if not, the next one gets a new one.
-module(playground_host).
-export([start/1, next/0, reply/2, write/2, spawn_options/0, options/1, compiled/1, load/3, unload/1, begin_run/1, end_run/1, log/2]).

%% The module that answers requests is the argument of `-run'.
start([Module]) ->
    Formatter = {logger_formatter, #{legacy_header => true, single_line => false}},
    ok = logger:add_handler(playground, ?MODULE, #{formatter => Formatter}),
    ok = logger:remove_handler(default),
    %% The library starts it at its first use, which would be in a run, and end with that.
    ok = timer:start(),
    %% No other program here finds the address of a name.
    ok = inet_db:set_lookup([file]),
    {Server, Ref} = spawn_monitor(fun() -> receive go -> playground:serve(list_to_atom(Module)) end end),
    Server ! go,
    %% Registered by now, or gone.
    registered(Server, Ref),
    %% A program may end it, which nothing can answer then.
    spawn(fun() -> Alive = monitor(process, Server), receive {'DOWN', Alive, _, _, _} -> halt(1) end end),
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

reply(json, Json) -> wasm:send(#{answer => iolist_to_binary(Json), spent => spent(erase(before))}).

write(Stream, Bytes) -> wasm:send(#{stream => Stream, bytes => base64:encode(Bytes)}).

spawn_options() -> [].
options(_) -> [].
compiled(Result) -> Result.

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

begin_run(Io) -> put(before, {code:all_loaded(), state(Io), false}), ok.

%% What the run logged and wrote to `standard_error' has been written: the emulator's
%% own reports pass through a process of the logger's.
end_run(_) ->
    try gen_server:call(logger_proxy, get_ref, 1000) catch _:_ -> ok end,
    io:put_chars(standard_error, []),
    io:put_chars(user, []),
    {Loaded, State, _} = get(before),
    %% Some are the library's, which makes them again.
    [persistent_term:erase(K) || {K, _} <- persistent_term:get(), not lists:keymember(K, 1, element(2, State))],
    put(before, {Loaded, State, forget(Loaded)}).

%% The modules the program loaded go, and the library's are found again where it put its own in
%% their place: whether it did. `List' and `Enum' may be among them, so only OTP's are called here.
forget(Before) ->
    New = [M || {M, Path} = Is <- code:all_loaded(), is_list(Path), not lists:prefix("/lib/", Path), not lists:member(Is, Before)],
    lists:foreach(fun unload/1, New),
    Own = [M || M <- New, lists:keymember(M, 1, Before)],
    lists:foreach(fun code:ensure_loaded/1, Own),
    Own =/= [].

spent(undefined) -> false;
spent({_, State, Replaced}) -> Replaced orelse state(none) =/= State.

%% What a program may change and the next one would find.
state(Io) ->
    {lists:delete(Io, processes()), lists:sort(persistent_term:get()), registered(), code:get_path(), logger:get_config(), ets:info(timer_tab, size), os:env(),
        [{A, lists:sort(application:get_all_env(A))} || {A, _, _} <- application:loaded_applications()],
        [{F, filelib:last_modified(F)} || Files <- ["*", "/tmp/*"], F <- filelib:wildcard(Files)],
        [ets:tab2list(T) || T <- [elixir_config], ets:whereis(T) =/= undefined]}.

log(Event, #{formatter := {Module, Config}}) ->
    write(stderr, unicode:characters_to_binary(Module:format(Event, Config))).
