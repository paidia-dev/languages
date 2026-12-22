%% SPDX-License-Identifier: MIT OR Apache-2.0
%% Fills a gap of AtomVM 0.7.0: it keeps no old code of a module, so there is none to purge.
-module(avm_code).
-export([ensure_modules_loaded/1, purge/1, soft_purge/1]).
ensure_modules_loaded(Ms) -> case [{M, E} || M <- Ms, {error, E} <- [code:ensure_loaded(M)]] of [] -> ok; Es -> {error, Es} end.
purge(_) -> false.
soft_purge(_) -> true.
