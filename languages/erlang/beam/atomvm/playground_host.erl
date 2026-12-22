%% SPDX-License-Identifier: MIT OR Apache-2.0
%%
%% What `playground' needs of AtomVM: a request is a call from JavaScript
%% (`Module.call' of its build for the web), the parts of a long one before it as
%% casts. Output goes to the C library's streams; on the standard error, byte 6 says
%% that the process is ready, and 14 and 15 are around what the program writes, as
%% the virtual machine writes its own messages there (atomvm.ts).
-module(playground_host).
-export([start/0, next/0, reply/2, write/2, spawn_options/0, run_options/0, load/3, unload/1, begin_run/1, end_run/1, halt/1]).
-export([parse_transform/2, new/2, load_binary/3]).

start() ->
    terms(),
    spawn_opt(fun() -> self() ! ready, playground:serve(playground) end, spawn_options()),
    receive after infinity -> ok end.

%% What `persistent_term' keeps, the logger's level too.
terms() -> persistent_term = ets:new(persistent_term, [named_table, public]).

%% A long list takes quadratic time in a heap that grows by a fixed amount, AtomVM's default.
spawn_options() -> [{atomvm_heap_growth, fibonacci}].

next() -> next([]).
next(Parts) ->
    receive
        ready -> console:print_err(<<6>>), next(Parts);
        %% A Stop that comes after its run's end is for nothing.
        {emscripten, {cast, <<"stop">>}} -> next(Parts);
        {emscripten, {cast, Part}} -> next([Part | Parts]);
        {emscripten, {call, Promise, Last}} -> {Promise, iolist_to_binary(lists:reverse(Parts, [Last]))}
    end.

reply(Promise, Json) -> emscripten:promise_resolve(Promise, iolist_to_binary(Json)).

write(stdout, Bytes) -> console:print(Bytes), ok;
write(stderr, Bytes) -> console:print_err([14, Bytes, 15]), ok.

%% The optimizer on SSA takes three quarters of a compilation here, more than any
%% small program gains from it.
run_options() -> [no_ssa_opt, {parse_transform, ?MODULE}].

%% Two built-in functions do less than they are asked without a word, and no module can
%% replace them: the program's calls of them are checked here first.
parse_transform({call, L, {remote, R, {atom, A, M}, {atom, B, F}}, As}, O) when {M, F} =:= {ets, new}; {M, F} =:= {code, load_binary} ->
    {call, L, {remote, R, {atom, A, ?MODULE}, {atom, B, F}}, parse_transform(As, O)};
parse_transform(T, O) when is_tuple(T) -> list_to_tuple(parse_transform(tuple_to_list(T), O));
parse_transform([H | T], O) -> [parse_transform(H, O) | parse_transform(T, O)];
parse_transform(T, _) -> T.

new(Name, Options) ->
    is_list(Options) andalso lists:member(ordered_set, Options) andalso error({not_supported_by_atomvm, "ets: ordered_set"}),
    ets:new(Name, Options).
load_binary(Module, File, Beam) ->
    code:is_loaded(Module) =:= false orelse error({not_supported_by_atomvm, "new code for a loaded module"}),
    code:load_binary(Module, File, Beam).

%% A module that is loaded stays, so the program's may not take the name of the library's.
%% An instruction AtomVM does not know ends the virtual machine: those after its last one
%% (186, atomvm.patch) are of OTP 29's native records.
load(Module, File, Beam) ->
    {ok, {_, [{_, <<_:64, Last:32, _/binary>>}]}} = beam_lib:chunks(Beam, ["Code"]),
    case get({program, Module}) =:= undefined andalso code:ensure_loaded(Module) of
        {module, Module} -> reserved;
        _ when Last > 186 -> {lacks, "AtomVM, which runs Erlang here, has no native records (-record #name{...})"};
        _ ->
            {module, Module} = code:load_binary(Module, File, Beam),
            put({program, Module}, true),
            ok
    end.
unload(_) -> ok.

begin_run(Io) ->
    register(user, Io),
    register(standard_error, playground_io:open("", fun(Bytes) -> write(stderr, Bytes) end)),
    ok.

end_run(_) ->
    Errors = whereis(standard_error),
    unregister(user),
    unregister(standard_error),
    playground_io:close(Errors),
    ets:delete(persistent_term),
    terms().

%% `erlang:halt', which AtomVM does not have: the run ends.
halt(Status) ->
    playground ! {halt, Status},
    receive after infinity -> ok end.
