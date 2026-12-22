%% SPDX-License-Identifier: MIT OR Apache-2.0
%% Fills a gap of AtomVM 0.7.0: it keeps no old code of a module, so there is none to purge.
-module(avm_code).
-export([purge/1, soft_purge/1]).
purge(_) -> false.
soft_purge(_) -> true.
