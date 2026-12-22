%% SPDX-License-Identifier: MIT OR Apache-2.0
%%
%% Makes the library modules that AtomVM and OTP both have, for AtomVM: each takes
%% its functions from one of the two and what that lacks from the other, so that
%% OTP's own code (the compiler, `gen_server', …) finds every function it calls.
%% AtomVM's come first where they are bound to its virtual machine, OTP's where the
%% module is Erlang on a few built-in functions. A module `avm_<name>' beside this
%% file comes before both: what neither has in a form AtomVM can run. A function that is
%% still missing is an error that says so, and is printed. Works on the modules' debug
%% information. None of this is needed once AtomVM (now 0.7.0) has OTP's whole library.
%%
%%   erl -noshell -s merge main -extra OUT OTP_EBIN… -- AVM_EBIN… -- OWN_EBIN
-module(merge).
-export([main/0]).

-define(AVM_FIRST, [erlang, erts_debug, erts_internal, os, code, init, file, crypto]).
-define(OTP_FIRST, [lists, string, maps, binary, unicode, ets, proc_lib, timer, io, gen_server]).

main() ->
    [Out | Args] = init:get_plain_arguments(),
    {Otp, ["--" | Rest]} = lists:splitwith(fun(A) -> A =/= "--" end, Args),
    {Avm, ["--", Own]} = lists:splitwith(fun(A) -> A =/= "--" end, Rest),
    [module(Out, M, [forms(["avm_" ++ atom_to_list(M)], [Own]), forms([atom_to_list(M)], Avm), forms([atom_to_list(M)], Otp)])
     || M <- ?AVM_FIRST],
    [module(Out, M, [forms(["avm_" ++ atom_to_list(M)], [Own]), forms([atom_to_list(M)], Otp), forms([atom_to_list(M)], Avm)])
     || M <- ?OTP_FIRST],
    halt().

%% The first source with forms gives the module its attributes, records and types,
%% without the functions an earlier one replaces.
module(Out, Name, [Own | Sources]) ->
    [First | More] = [S || S <- Sources, S =/= none],
    Every = lists:usort(lists:append([exports(S) || S <- [First | More]])),
    %% What the built-in functions of the first are here: the others' or nothing.
    Stubs = stubs(First) -- lists:append([stubs(M) || M <- More]),
    Replaced = case Own of none -> []; _ -> exports(Own) end,
    Base = without(First, Replaced ++ case lists:member(Name, ?OTP_FIRST) of true -> Stubs; false -> [] end),
    {Merged, _} = lists:foldl(fun add/2, {Base, 1}, [S || S <- [Own | More], S =/= none]),
    Lack = Every -- exports(Merged),
    io:format("~s lacks~s~n", [Name, [io_lib:format(" ~s/~w", [F, A]) || {F, A} <- Lack]]),
    Options = [debug_info, binary, report_errors, nowarn_unused_function, {nowarn_unused_type, []}, no_auto_import_warn],
    {ok, _, Beam} = compile:forms(lacking(Name, Lack, Merged), Options),
    ok = file:write_file(filename:join(Out, atom_to_list(Name) ++ ".beam"), Beam).

%% Each function that is missing, as one that says so.
lacking(M, Lack, Forms) ->
    {Head, Tail} = lists:splitwith(fun(F) -> element(1, F) =/= function end, Forms),
    Error = fun(F, A) -> erl_parse:abstract({not_supported_by_atomvm, {M, F, A}}) end,
    Head ++ [{attribute, 0, export, Lack}] ++
        [{function, 0, F, A, [{clause, 0, [{var, 0, '_'} || _ <- lists:seq(1, A)], [], [{call, 0, {remote, 0, {atom, 0, erlang}, {atom, 0, error}}, [Error(F, A)]}]}]} || {F, A} <- Lack] ++ Tail.

forms([Name], Dirs) ->
    case [F || D <- Dirs, F <- [filename:join(D, Name ++ ".beam")], filelib:is_regular(F)] of
        [] -> none;
        [File | _] ->
            {ok, {_, [{abstract_code, {raw_abstract_v1, Fs}}]}} = beam_lib:chunks(File, [abstract_code]),
            [F || F <- Fs, element(1, F) =/= attribute orelse not lists:member(element(3, F), [doc, moduledoc])]
    end.

%% The functions Other exports and Base lacks, with the private ones they use.
add(Other, {Base, N}) ->
    Prefix = "more" ++ integer_to_list(N) ++ "_",
    Have = exports(Base),
    Funs = #{{F, A} => Fm || {function, _, F, A, _} = Fm <- Other},
    New = [
        FA
     || FA <- exports(Other), not lists:member(FA, Have),
        not lists:member(FA, [{module_info, 0}, {module_info, 1}, {behaviour_info, 1}]),
        implemented(maps:get(FA, Funs, none))
    ],
    Private = closure(New, Funs, Have, #{}),
    Renamed = #{K => list_to_atom(Prefix ++ atom_to_list(F)) || {F, _} = K <- maps:keys(Private), not lists:member(K, New)},
    Added = [rename(maps:get(FA, Funs), Renamed) || FA <- lists:usort(New ++ maps:keys(Renamed))],
    Known = [R || {attribute, _, record, {R, _}} <- Base],
    Records = [untyped(A) || {attribute, _, record, {R, _}} = A <- Other, not lists:member(R, Known)],
    Auto = case [x || {attribute, _, compile, {no_auto_import, _}} <- Base] of
        [] -> [A || {attribute, _, compile, {no_auto_import, _}} = A <- Other];
        _ -> []
    end,
    Imports = [A || {attribute, _, import, _} = A <- Other],
    {Head, Tail} = lists:splitwith(fun(F) -> element(1, F) =/= function end, Base),
    Eof = [E || {eof, _} = E <- Tail],
    {Head ++ Auto ++ [{attribute, 0, export, New} | Records] ++ Imports ++ (Tail -- Eof) ++ Added ++ Eof, N + 1}.

untyped({attribute, L, record, {R, Fields}}) ->
    {attribute, L, record, {R, [case F of {typed_record_field, G, _} -> G; _ -> F end || F <- Fields]}}.

exports(Fs) ->
    case [x || {attribute, _, compile, O} <- Fs, O =:= export_all orelse is_list(O) andalso lists:member(export_all, O)] of
        [] -> lists:append([E || {attribute, _, export, E} <- Fs]);
        _ -> [{F, A} || {function, _, F, A, _} <- Fs]
    end.

without(Fs, Names) ->
    [
        case F of {attribute, L, export, E} -> {attribute, L, export, E -- Names}; _ -> F end
     || F <- Fs,
        case F of
            {function, _, G, A, _} -> not lists:member({G, A}, Names);
            {attribute, _, spec, {FA, _}} -> not lists:member(FA, Names);
            _ -> true
        end
    ].

%% A built-in function: its body only says that the virtual machine lacks it.
stubs(Fs) -> [{F, A} || {function, _, F, A, _} = Fm <- Fs, not implemented(Fm)].
implemented(none) -> false;
implemented({function, _, _, _, [{clause, _, _, _, Body} | _]}) ->
    case lists:last(Body) of
        {call, _, {remote, _, {atom, _, erlang}, {atom, _, nif_error}}, _} -> false;
        _ -> true
    end.

closure([], _, _, Seen) -> Seen;
closure([FA | Rest], Funs, Have, Seen) ->
    case Funs of
        #{FA := Form} when not is_map_key(FA, Seen) ->
            Next = [C || C <- calls(Form), is_map_key(C, Funs), not lists:member(C, Have)],
            closure(Next ++ Rest, Funs, Have, Seen#{FA => true});
        _ -> closure(Rest, Funs, Have, Seen)
    end.

calls({call, _, {atom, _, F}, As}) -> [{F, length(As)} | calls(As)];
calls({'fun', _, {function, F, A}}) when is_atom(F) -> [{F, A}];
calls(T) when is_tuple(T) -> calls(tuple_to_list(T));
calls([H | T]) -> calls(H) ++ calls(T);
calls(_) -> [].

rename({function, L, F, A, Cs}, R) -> {function, L, maps:get({F, A}, R, F), A, ren(Cs, R)}.
ren({call, L, {atom, L2, F}, As}, R) -> {call, L, {atom, L2, maps:get({F, length(As)}, R, F)}, ren(As, R)};
ren({'fun', L, {function, F, A}}, R) when is_atom(F) -> {'fun', L, {function, maps:get({F, A}, R, F), A}};
ren(T, R) when is_tuple(T) -> list_to_tuple([ren(E, R) || E <- tuple_to_list(T)]);
ren([H | T], R) -> [ren(H, R) | ren(T, R)];
ren(T, _) -> T.
