%% SPDX-License-Identifier: MIT OR Apache-2.0
%% Fills a gap of AtomVM 0.7.0: a function of `lists' that is built into the BEAM.
-module(avm_lists).
-export([keysearch/3]).

keysearch(Key, N, L) -> case lists:keyfind(Key, N, L) of false -> false; T -> {value, T} end.
