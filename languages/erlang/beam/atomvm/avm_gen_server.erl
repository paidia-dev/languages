%% SPDX-License-Identifier: MIT OR Apache-2.0
%% Fills a gap of AtomVM 0.7.0, which refuses `{Name, node()}' as the address of a process of this
%% node: `gen_server:cast/2' and `abcast/2' would lose the message without a word.
-module(avm_gen_server).
-export([do_send/2]).

do_send({Name, Node}, Msg) when Node =:= node() -> do_send(Name, Msg);
do_send(To, Msg) -> try erlang:send(To, Msg), ok catch error:_ -> ok end.
