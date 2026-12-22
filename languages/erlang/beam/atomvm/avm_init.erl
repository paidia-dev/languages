%% SPDX-License-Identifier: MIT OR Apache-2.0
%% In place of AtomVM 0.7.0's start, whatever later versions add: without its `kernel' application, whose code server only a build
%% with native code uses. Stopping the system ends the run.
-module(avm_init).
-export([boot/1, stop/0, stop/1]).
boot([_, Module]) -> Module:start().
stop() -> playground_host:halt(0).
stop(Status) -> playground_host:halt(Status).
