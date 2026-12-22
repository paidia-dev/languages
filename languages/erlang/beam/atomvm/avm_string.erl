%% SPDX-License-Identifier: MIT OR Apache-2.0
%% Fills a gap of AtomVM 0.7.0: what `string:to_float/1' is built on, on the BEAM a built-in function.
-module(avm_string).
-export([list_to_float/1]).

list_to_float([C | _] = S) when C > $\s ->
    case io_lib:fread("~f", S) of {ok, [F], Rest} -> {F, Rest}; _ -> {error, no_float} end;
list_to_float(_) -> {error, no_float}.
