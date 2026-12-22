%% SPDX-License-Identifier: MIT OR Apache-2.0
%% Fills a gap of AtomVM 0.7.0: built-in functions that OTP's `maps', `erlang'
%% and `string:to_integer/1' use.
-module(avm_erts_internal).
-export([list_to_integer/2, map_next/3, time_unit/0]).
%% An iterator's step, for OTP's maps: AtomVM's NIF has the same iterators.
map_next(Path, Map, iterator) -> maps:next([Path | Map]);
map_next(Path, Map, List) when is_list(List) ->
    case maps:next([Path | Map]) of none -> List; {K, V, I} -> [{K, V} | case I of none -> List; [P | _] -> map_next(P, Map, List) end] end.

list_to_integer([$- | L], 10) -> case digits(L) of {N, Rest} -> {-N, Rest}; No -> No end;
list_to_integer([$+ | L], 10) -> digits(L);
list_to_integer(L, 10) when is_list(L) -> digits(L);
list_to_integer(_, 10) -> not_a_list.
digits(L) ->
    case lists:splitwith(fun(C) -> C >= $0 andalso C =< $9 end, L) of {[], _} -> no_integer; {Ds, Rest} -> {erlang:list_to_integer(Ds), Rest} end.

%% The native time unit is the nanosecond.
time_unit() -> 1000000000.
