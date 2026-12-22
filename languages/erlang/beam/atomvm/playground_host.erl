%% SPDX-License-Identifier: MIT OR Apache-2.0
%%
%% What `playground' needs of AtomVM: a request is a call from JavaScript
%% (`Module.call' of its build for the web), the parts of a long one before it as
%% casts. Output goes to the C library's streams; on the standard error, byte 6 says
%% that the process is ready and 4 that it is gone, and 14 and 15 are around what the
%% program writes, as the virtual machine writes its own messages there (atomvm.ts).
-module(playground_host).
-export([start/0, next/0, reply/2, write/2, spawn_options/0, options/1, compiled/1, format_error/1, load/3, unload/1, begin_run/1, end_run/1, halt/1]).
-export([parse_transform/2, new/2, load_binary/3]).

start() ->
    %% What `persistent_term' keeps, the logger's level too.
    persistent_term = ets:new(persistent_term, [named_table, public]),
    {_, Ref} = spawn_opt(fun() -> self() ! ready, playground:serve(playground) end, [monitor | spawn_options()]),
    %% A program may end it. The virtual machine ends with this process.
    receive {'DOWN', Ref, _, _, _} -> console:print_err(<<4>>) end.

%% A long list takes quadratic time in a heap that grows by a fixed amount, AtomVM's default.
spawn_options() -> [{atomvm_heap_growth, fibonacci}].

next() -> next([]).
next(Parts) ->
    receive
        ready -> console:print_err(<<6>>), next(Parts);
        %% A Stop that comes after its run's end is for nothing.
        {emscripten, {cast, <<"stop">>}} -> next(Parts);
        {emscripten, {cast, <<"halt">>}} -> exit(normal);
        {emscripten, {cast, Part}} -> next([Part | Parts]);
        {emscripten, {call, Promise, Last}} -> {Promise, iolist_to_binary(lists:reverse(Parts, [Last]))}
    end.

reply(Promise, Json) -> emscripten:promise_resolve(Promise, iolist_to_binary(Json)).

write(stdout, Bytes) -> console:print(Bytes), ok;
write(stderr, Bytes) -> console:print_err([14, Bytes, 15]), ok.

%% The optimizer on SSA takes three quarters of a compilation here, more than any
%% small program gains from it.
options(asm) -> [no_ssa_opt];
options(run) -> [{parse_transform, ?MODULE} | options(asm)].

%% A number AtomVM does not have ends the scanner or a pass of the compiler, which say nothing of it.
compiled({error, Es, Ws}) -> {error, [{F, [why(E) || E <- Of]} || {F, Of} <- Es], Ws};
compiled(Done) -> Done.
why({L, epp, cannot_parse}) -> {L, ?MODULE, "this form cannot be read"};
why({L, compile, {crash, Pass, _, _}}) -> {L, ?MODULE, io_lib:format("the compiler failed in ~s", [Pass])};
why({compile, {crash, _, _, _}} = E) -> why({none, E});
why({none, {M, E}}) -> why({none, M, E});
why(E) -> E.
format_error(What) -> [What, ": a number may be too large, as AtomVM, which runs Erlang here, has integers of at most 256 bits"].

%% Two built-in functions do less than they are asked without a word, and no module can
%% replace them: the program's calls of them are checked here first.
parse_transform({call, L, {remote, R, {atom, A, M}, {atom, B, F}}, As}, O) when {M, F} =:= {ets, new}; {M, F} =:= {code, load_binary} ->
    {call, L, {remote, R, {atom, A, ?MODULE}, {atom, B, F}}, parse_transform(As, O)};
parse_transform(T, O) when is_tuple(T) -> list_to_tuple(parse_transform(tuple_to_list(T), O));
parse_transform([H | T], O) -> [parse_transform(H, O) | parse_transform(T, O)];
parse_transform(T, _) -> T.

%% The options from `compressed' on are about speed and memory alone.
new(Name, Options) ->
    Known = [set, bag, duplicate_bag, named_table, keypos, public, protected, private, compressed, read_concurrency, write_concurrency, decentralized_counters],
    [error({not_supported_by_atomvm, {ets, new, O}}) || O <- Options, not lists:member(case O of {K, _} -> K; _ -> O end, Known)],
    ets:new(Name, Options).
load_binary(Module, File, Beam) ->
    code:is_loaded(Module) =:= false orelse error({not_supported_by_atomvm, "new code for a loaded module"}),
    code:load_binary(Module, File, Beam).

%% The program's module may not take the place of the library's. What is loaded stays: the
%% next run has a virtual machine of its own (atomvm.ts).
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
    playground_io:close(Errors).

%% `erlang:halt', which AtomVM does not have: the run ends.
halt(Status) ->
    playground ! {halt, Status},
    receive after infinity -> ok end.
