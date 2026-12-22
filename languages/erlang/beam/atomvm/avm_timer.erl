%% SPDX-License-Identifier: MIT OR Apache-2.0
%% Fills a gap of AtomVM 0.7.0, which has no ordered ETS tables, as OTP's timer server needs: each is a
%% timer of the virtual machine or a process of its own.
-module(avm_timer).
-export([start/0, send_after/2, send_after/3, exit_after/2, exit_after/3, kill_after/1, kill_after/2, apply_after/2, apply_after/3,
    apply_after/4, send_interval/2, send_interval/3, apply_interval/2, apply_interval/3, apply_interval/4, cancel/1]).
-define(TIME(T), is_integer(T), T >= 0).

start() -> ok.
send_after(T, M) -> send_after(T, self(), M).
send_after(T, P, M) when ?TIME(T) -> {ok, {timer, erlang:send_after(T, to(P), M)}};
send_after(_, _, _) -> {error, badarg}.
%% A process of this node by its name, which the virtual machine takes without the node alone.
to({Name, Node}) when Node =:= node() -> Name;
to(P) -> P.
exit_after(T, R) -> exit_after(T, self(), R).
exit_after(T, P, R) -> after_(T, fun() -> exit(P, R) end).
kill_after(T) -> exit_after(T, kill).
kill_after(T, P) -> exit_after(T, P, kill).
apply_after(T, F) -> after_(T, F).
apply_after(T, F, As) -> after_(T, fun() -> apply(F, As) end).
apply_after(T, M, F, As) -> after_(T, fun() -> apply(M, F, As) end).
send_interval(T, M) -> send_interval(T, self(), M).
send_interval(T, P, M) -> every(T, to(P), fun() -> to(P) ! M end).
apply_interval(T, F) -> every(T, self(), fun() -> spawn(F) end).
apply_interval(T, F, As) -> every(T, self(), fun() -> spawn(fun() -> apply(F, As) end) end).
apply_interval(T, M, F, As) -> every(T, self(), fun() -> spawn(M, F, As) end).

cancel({timer, Ref}) -> erlang:cancel_timer(Ref), {ok, cancel};
cancel({process, P}) -> P ! cancel, {ok, cancel};
cancel(_) -> {error, badarg}.

after_(T, F) when ?TIME(T) -> {ok, {process, spawn(fun() -> receive cancel -> ok after T -> F() end end)}};
after_(_, _) -> {error, badarg}.
%% As long as the process it is for lives.
every(T, P, F) when ?TIME(T) ->
    {ok, {process, spawn(fun() -> erlang:monitor(process, P), tick(erlang:monotonic_time(millisecond), T, F) end)}};
every(_, _, _) -> {error, badarg}.
tick(Last, T, F) ->
    Next = Last + T,
    receive
        cancel -> ok;
        {'DOWN', _, process, _, _} -> ok
    after max(0, Next - erlang:monotonic_time(millisecond)) -> F(), tick(Next, T, F)
    end.
