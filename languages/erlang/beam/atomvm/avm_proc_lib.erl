%% SPDX-License-Identifier: MIT OR Apache-2.0
%% Fills a gap of AtomVM 0.7.0, whose process_info/2 knows few keys: what a crash report asks
%% about its own process.
-module(avm_proc_lib).
-export([get_process_info/2]).

get_process_info(Pid, Tags) when is_list(Tags) -> [get_process_info(Pid, T) || T <- Tags];
get_process_info(Pid, dictionary) when Pid =:= self() -> {dictionary, erlang:get()};
get_process_info(_, status) -> {status, running};
get_process_info(_, reductions) -> {reductions, not_known_to_atomvm};
get_process_info(Pid, messages) ->
    {messages, case erlang:process_info(Pid, message_queue_len) of {_, 0} -> []; _ -> not_known_to_atomvm end};
get_process_info(Pid, {dictionary, '$process_label'}) when Pid =:= self() ->
    {process_label, erlang:get('$process_label')};
get_process_info(Pid, Tag) ->
    try erlang:process_info(Pid, Tag) of [] -> {Tag, []}; Info -> Info catch _:_ -> undefined end.
