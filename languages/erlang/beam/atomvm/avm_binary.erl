%% SPDX-License-Identifier: MIT OR Apache-2.0
%% Fills a gap of AtomVM 0.7.0: functions its `binary' lacks, and OTP's has only as built-in ones.
-module(avm_binary).
-export([compile_pattern/1, matches/2, matches/3, decode_unsigned/1, decode_unsigned/2, encode_unsigned/1, encode_unsigned/2, longest_common_suffix/1, part/2]).
%% Looked for in nothing, a pattern that is none is an error.
compile_pattern(P) -> nomatch = binary:match(<<>>, P), P.
matches(B, P) -> found(B, P, 0, erlang:byte_size(B)).
matches(B, P, []) -> matches(B, P);
matches(B, P, [{scope, {S, L}}]) -> found(B, P, erlang:min(S, S + L), erlang:max(S, S + L)).
found(B, P, S, E) ->
    case binary:match(B, P, [{scope, {S, E - S}}]) of nomatch -> []; {I, L} = M -> [M | found(B, P, I + L, E)] end.
decode_unsigned(B) -> decode_unsigned(B, big).
decode_unsigned(B, big) -> N = erlang:bit_size(B), <<I:N/big>> = B, I;
decode_unsigned(B, little) -> N = erlang:bit_size(B), <<I:N/little>> = B, I.
encode_unsigned(I) -> encode_unsigned(I, big).
encode_unsigned(I, E) when I >= 0 ->
    N = bytes(I bsr 8, 1) * 8,
    case E of big -> <<I:N/big>>; little -> <<I:N/little>> end.
bytes(0, N) -> N;
bytes(I, N) -> bytes(I bsr 8, N + 1).
longest_common_suffix(Bs) -> binary:longest_common_prefix([erlang:list_to_binary(lists:reverse(erlang:binary_to_list(B))) || B <- Bs]).
part(B, {S, L}) -> binary:part(B, S, L).
