%% SPDX-License-Identifier: MIT OR Apache-2.0
%% Fills a gap of AtomVM 0.7.0: a question of OTP's formatter, which its `io' lacks.
%% A list of characters of any script prints as text.
-module(avm_io).
-export([printable_range/0]).
printable_range() -> unicode.
