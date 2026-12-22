%% SPDX-License-Identifier: MIT OR Apache-2.0
%% Fills a gap of AtomVM 0.7.0: OTP's maps:take/2 is a built-in function.
-module(avm_maps).
-export([take/2]).
take(K, M) -> case M of #{K := V} -> {V, maps:remove(K, M)}; #{} -> error; _ -> erlang:error({badmap, M}) end.
