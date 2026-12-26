%% SPDX-License-Identifier: MIT OR Apache-2.0
%% Fills gaps of AtomVM 0.7.0: what OTP's `erlang' has and its own lacks, in terms of what it has.
%% What cannot be done right with it is left to merge.erl, which makes it an error.
-module(avm_erlang).
-export([adler32/1, append/2, apply/3, binary_part/2, binary_to_list/3, bump_reductions/1, check_old_code/1, date/0, is_record/1, is_record/3, link/2, make_tuple/3, md5_final/1, md5_init/0, md5_update/2, now/0, ports/0, posixtime_to_universaltime/1, subtract/2, time/0, universaltime_to_posixtime/1, append_element/2, cancel_timer/2, external_size/1, fun_info_mfa/1, get_keys/0, get_keys/1,
    halt/0, halt/1, halt/2, hibernate/0, hibernate/3, iolist_to_iovec/1, list_to_pid/1, localtime_to_universaltime/1, localtime_to_universaltime/2, md5/1, nodes/0, nodes/1,
    phash/2, phash2/1, phash2/2, registered/0, send/3, send_after/4, spawn/2, spawn/4, spawn_link/2,
    spawn_link/4, spawn_opt/3, spawn_opt/5, start_timer/4, statistics/1, time_offset/0, time_offset/1, universaltime_to_localtime/1, yield/0]).
-compile({no_auto_import, [binary_part/2, binary_to_list/3, bump_reductions/1, check_old_code/1, date/0, is_record/3, link/2, make_tuple/3, now/0, ports/0, time/0, apply/3, halt/0, halt/1, halt/2, list_to_pid/1, nodes/0, nodes/1,
    registered/0, spawn/2, spawn/4, spawn_link/2, spawn_link/4, spawn_opt/3, spawn_opt/5, get_keys/0, get_keys/1, cancel_timer/2]}).

append_element(T, E) -> erlang:list_to_tuple(erlang:tuple_to_list(T) ++ [E]).
%% The value of the option K. One that is not of those is an error, as is one that cannot be honoured, below.
option(K, Default, O, Ks) ->
    [erlang:error({not_supported_by_atomvm, X}) || X <- O, not lists:member(case X of {N, _} -> N; _ -> X end, Ks)],
    proplists:get_value(K, O, Default).
cancel_timer(Ref, O) ->
    Left = erlang:cancel_timer(Ref),
    case {option(info, true, O, [info, async]), option(async, false, O, [info, async])} of
        {true, false} -> Left;
        {true, true} -> erlang:self() ! {cancel_timer, Ref, Left}, ok;
        {false, _} -> ok
    end.
send_after(T, D, M, O) -> erlang:send_after(from_now(T, O), D, M).
start_timer(T, D, M, O) -> timer_manager:start_timer(from_now(T, O), D, M).
from_now(T, O) -> case option(abs, false, O, [abs]) of true -> erlang:max(0, T - erlang:monotonic_time(millisecond)); false -> T end.
%% Nothing here suspends the sender or connects to a node.
send(To, M, O) -> option(none, none, O, [nosuspend, noconnect]), erlang:send(To, M), ok.
nodes() -> [].
nodes(T) when T =:= this; T =:= known -> [erlang:node()];
nodes(T) when T =:= visible; T =:= hidden; T =:= connected -> [].
external_size(T) -> erlang:byte_size(erlang:term_to_binary(T)).
fun_info_mfa(F) ->
    {module, M} = erlang:fun_info(F, module), {name, N} = erlang:fun_info(F, name), {arity, A} = erlang:fun_info(F, arity), {M, N, A}.
%% Counted from the first call, not from the start of the virtual machine.
statistics(wall_clock) ->
    Now = erlang:monotonic_time(millisecond),
    {Start, Last} = persistent_term:get(playground_wall_clock, {Now, Now}),
    persistent_term:put(playground_wall_clock, {Start, Now}),
    {Now - Start, Now - Last};
statistics(What) -> erlang:error({not_supported_by_atomvm, {erlang, statistics, What}}).
get_keys() -> [K || {K, _} <- erlang:get()].
get_keys(V) -> [K || {K, W} <- erlang:get(), W =:= V].
halt() -> playground_host:halt(0).
halt(S) -> playground_host:halt(S).
%% What was written is always sent.
halt(S, O) -> option(flush, true, O, [flush]), playground_host:halt(S).
%% No smaller heap, but the wait for a message; and nothing after hibernate/3 is reached.
hibernate() ->
    case erlang:process_info(erlang:self(), message_queue_len) of
        {_, 0} -> receive after 5 -> hibernate() end;
        _ -> true
    end.
hibernate(M, F, A) -> hibernate(), erlang:apply(M, F, A), erlang:exit(normal).
iolist_to_iovec(L) -> [erlang:iolist_to_binary(L)].
list_to_pid(L) -> find(L, erlang:processes(), fun erlang:pid_to_list/1).
find(L, [P | Ps], F) -> case F(P) of L -> P; _ -> find(L, Ps, F) end;
find(_, [], _) -> erlang:error(badarg).
localtime_to_universaltime(T) -> shift(T, -1).
localtime_to_universaltime(T, undefined) -> shift(T, -1).
universaltime_to_localtime(T) -> shift(T, 1).
%% By the zone's present offset, so only for a time near to now.
shift(T, Sign) ->
    [At, Local, Now] = [calendar:datetime_to_gregorian_seconds(D) || D <- [T, erlang:localtime(), erlang:universaltime()]],
    erlang:abs(At - Now) < 172800 orelse erlang:error({not_supported_by_atomvm, "the local time of another day"}),
    calendar:gregorian_seconds_to_datetime(At + Sign * 60 * erlang:round((Local - Now) / 60)).
md5(D) -> crypto:hash(md5, erlang:iolist_to_binary(D)).
phash(T, R) -> phash2(T, R) + 1.
phash2(T) -> phash2(T, 134217728).
phash2(T, R) -> <<H:32, _/binary>> = md5(erlang:term_to_binary(T)), H rem R.
registered() -> lists:append([case erlang:process_info(P, registered_name) of {registered_name, N} when N =/= [] -> [N]; _ -> [] end || P <- erlang:processes()]).
spawn(N, F) -> N = erlang:node(), erlang:spawn(F).
spawn(N, M, F, A) -> N = erlang:node(), erlang:spawn(M, F, A).
spawn_link(N, F) -> N = erlang:node(), erlang:spawn_link(F).
spawn_link(N, M, F, A) -> N = erlang:node(), erlang:spawn_link(M, F, A).
spawn_opt(N, F, O) -> N = erlang:node(), erlang:spawn_opt(F, O).
spawn_opt(N, M, F, A, O) -> N = erlang:node(), erlang:spawn_opt(M, F, A, O).
time_offset() -> erlang:system_time() - erlang:monotonic_time().
time_offset(U) -> erlang:system_time(U) - erlang:monotonic_time(U).
yield() -> receive after 0 -> true end.
apply(M, F, []) -> M:F();
apply(M, F, [A1]) -> M:F(A1);
apply(M, F, [A1, A2]) -> M:F(A1, A2);
apply(M, F, [A1, A2, A3]) -> M:F(A1, A2, A3);
apply(M, F, [A1, A2, A3, A4]) -> M:F(A1, A2, A3, A4);
apply(M, F, [A1, A2, A3, A4, A5]) -> M:F(A1, A2, A3, A4, A5);
apply(M, F, [A1, A2, A3, A4, A5, A6]) -> M:F(A1, A2, A3, A4, A5, A6);
apply(M, F, [A1, A2, A3, A4, A5, A6, A7]) -> M:F(A1, A2, A3, A4, A5, A6, A7);
apply(M, F, [A1, A2, A3, A4, A5, A6, A7, A8]) -> M:F(A1, A2, A3, A4, A5, A6, A7, A8);
apply(M, F, [A1, A2, A3, A4, A5, A6, A7, A8, A9]) -> M:F(A1, A2, A3, A4, A5, A6, A7, A8, A9);
apply(M, F, [A1, A2, A3, A4, A5, A6, A7, A8, A9, A10]) -> M:F(A1, A2, A3, A4, A5, A6, A7, A8, A9, A10);
apply(M, F, [A1, A2, A3, A4, A5, A6, A7, A8, A9, A10, A11]) -> M:F(A1, A2, A3, A4, A5, A6, A7, A8, A9, A10, A11);
apply(M, F, [A1, A2, A3, A4, A5, A6, A7, A8, A9, A10, A11, A12]) -> M:F(A1, A2, A3, A4, A5, A6, A7, A8, A9, A10, A11, A12);
apply(_, _, [_, _, _, _, _, _, _, _, _, _, _, _, _ | _]) -> erlang:error({not_supported_by_atomvm, {erlang, apply, "more than 12 arguments"}}).

adler32(D) -> {A, B} = lists:foldl(fun(C, {X, Y}) -> X1 = (X + C) rem 65521, {X1, (Y + X1) rem 65521} end, {1, 0}, erlang:binary_to_list(erlang:iolist_to_binary(D))), B bsl 16 bor A.
append(A, B) -> A ++ B.
subtract(A, B) -> A -- B.
binary_part(B, {S, L}) -> erlang:binary_part(B, S, L).
binary_to_list(B, F, T) -> erlang:binary_to_list(erlang:binary_part(B, F - 1, T - F + 1)).
bump_reductions(_) -> true.
check_old_code(_) -> false.
date() -> {D, _} = erlang:localtime(), D.
time() -> {_, T} = erlang:localtime(), T.
now() -> erlang:timestamp().
is_record(_) -> false.
is_record(T, N, S) -> erlang:is_tuple(T) andalso erlang:tuple_size(T) =:= S andalso erlang:element(1, T) =:= N.
link(P, []) -> erlang:link(P).
make_tuple(N, D, L) -> lists:foldl(fun({I, V}, T) -> erlang:setelement(I, T, V) end, erlang:make_tuple(N, D), L).
md5_init() -> <<>>.
md5_update(C, D) -> erlang:iolist_to_binary([C, D]).
md5_final(C) -> md5(C).
ports() -> [].
posixtime_to_universaltime(S) -> calendar:gregorian_seconds_to_datetime(S + 62167219200).
universaltime_to_posixtime(T) -> calendar:datetime_to_gregorian_seconds(T) - 62167219200.
