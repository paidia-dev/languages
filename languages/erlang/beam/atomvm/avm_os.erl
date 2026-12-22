%% SPDX-License-Identifier: MIT OR Apache-2.0
%% Fills gaps of AtomVM 0.7.0: what OTP's modules ask `os', answered for a browser.
-module(avm_os).
-export([type/0, version/0, getpid/0, find_executable/1, cmd/1, cmd/2, timestamp/0, perf_counter/0]).
type() -> {unix, linux}.
version() -> {0, 0, 0}.
getpid() -> "1".
find_executable(_) -> false.
cmd(Command) -> cmd(Command, #{}).
cmd(_, _) -> erlang:error({not_supported_by_atomvm, {os, cmd, 2}}).
timestamp() -> erlang:timestamp().
perf_counter() -> erlang:monotonic_time().
