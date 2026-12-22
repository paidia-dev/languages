%% SPDX-License-Identifier: MIT OR Apache-2.0
%% Fills a gap of AtomVM 0.7.0: OTP's persistent terms, in a table that
%% `playground_host:prepare' makes.
-module(persistent_term).
-export([get/0, get/1, get/2, put/2, put_new/2, erase/1, info/0]).
-compile({no_auto_import, [get/0, get/1, put/2, erase/1]}).

get(Key) ->
    case ets:lookup(?MODULE, Key) of
        [{_, Value}] -> Value;
        [] -> erlang:error(badarg, [Key])
    end.
get(Key, Default) ->
    case ets:lookup(?MODULE, Key) of
        [{_, Value}] -> Value;
        [] -> Default
    end.
put(Key, Value) -> ets:insert(?MODULE, {Key, Value}), ok.
put_new(Key, Value) ->
    case get(Key, ?MODULE) of
        ?MODULE -> put(Key, Value);
        Value -> ok;
        _ -> erlang:error(badarg, [Key, Value])
    end.
erase(Key) -> Had = ets:member(?MODULE, Key), ets:delete(?MODULE, Key), Had.
get() -> erlang:error(undef).
info() -> erlang:error(undef).
