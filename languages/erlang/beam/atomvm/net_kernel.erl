%% SPDX-License-Identifier: MIT OR Apache-2.0
%% Fills a gap of AtomVM 0.7.0: what `io' asks before it speaks to a device: every process is of this node.
-module(net_kernel).
-export([dflag_unicode_io/1]).
dflag_unicode_io(_) -> true.
