%% SPDX-License-Identifier: MIT OR Apache-2.0
%%
%% What `playground' needs of Popcorn's BEAM: a request is a message from JavaScript
%% (`{wasm, _}'), and answers and output are messages to it (`wasm:send'). What OTP
%% and the emulator log goes where the program's errors go.
-module(playground_host).
-export([start/1, next/0, reply/2, ask/0, write/2, spawn_options/0, options/1, compiled/1, load/3, begin_run/1, end_run/0, log/2]).

%% The module that answers requests is the argument of `-run'.
start([Module]) ->
    Formatter = {logger_formatter, #{legacy_header => true, single_line => false}},
    ok = logger:add_handler(playground, ?MODULE, #{formatter => Formatter}),
    ok = logger:remove_handler(default),
    %% No other program here finds the address of a name.
    ok = inet_db:set_lookup([file]),
    %% A module is read from its file at its first use, which takes the compiler's some 200 ms:
    %% they are used here, before a Run.
    playground:answer(#{<<"do">> => <<"asm">>, <<"file">> => <<"main.erl">>, <<"text">> => <<"main(_) -> [X || X <- [1]].">>}),
    {Server, Ref} = spawn_monitor(fun() -> receive go -> playground:serve(list_to_atom(Module)) end end),
    Server ! go,
    %% Registered by now, or gone.
    registered(Server, Ref),
    %% A program may end it, which nothing can answer then.
    spawn(fun() -> Alive = monitor(process, Server), receive {'DOWN', Alive, _, _, _} -> wait_if_stopping(), halt(1) end end),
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

next() -> receive {wasm, Json} when is_binary(Json) -> {json, Json} end.
reply(json, Json) -> wasm:send(#{answer => iolist_to_binary(Json)}).

%% The reader's next line in JSON, `null' at the end of the input.
ask() ->
    register(playground_input, self()),
    wasm:send(#{ask => true}),
    {json, Line} = next(),
    Line.

write(Stream, Bytes) -> wasm:send(#{stream => Stream, bytes => base64:encode(Bytes)}).

spawn_options() -> [].
options(_) -> [].
compiled(Result) -> Result.

load(Module, File, Beam) ->
    case code:which(Module) of
        Library when Library =:= preloaded; hd(Library) =:= $/ -> reserved;
        _ ->
            code:purge(Module),
            {module, Module} = code:load_binary(Module, File, Beam),
            ok
    end.

begin_run(_) -> ok.

%% After `init:stop/1' the end that the program asked for is the answer: who asks here waits for it.
wait_if_stopping() -> case init:get_status() of {stopping, _} -> receive after infinity -> ok end; _ -> ok end.

%% What the run logged and wrote to `standard_error' has been written: the emulator's
%% own reports pass through a process of the logger's. A program may have ended any of them.
end_run() ->
    wait_if_stopping(),
    try gen_server:call(logger_proxy, get_ref, 1000) catch _:_ -> ok end,
    [try io:put_chars(Device, []) catch _:_ -> ok end || Device <- [standard_error, user]].

log(Event, #{formatter := {Module, Config}}) ->
    write(stderr, unicode:characters_to_binary(Module:format(Event, Config))).
