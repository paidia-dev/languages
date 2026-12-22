%% SPDX-License-Identifier: MIT OR Apache-2.0
%% Fills a gap of AtomVM 0.7.0: its `application' is not what OTP's modules call. No application is
%% started here; they ask for settings, and find none.
-module(application).
-export([get_env/1, get_env/2, get_env/3, get_all_env/0, get_all_env/1, set_env/3, set_env/4, unset_env/2, get_application/0,
    get_application/1, get_key/1, get_key/2, get_supervisor/1, loaded_applications/0, which_applications/0, ensure_started/1,
    ensure_started/2, ensure_all_started/1, ensure_all_started/2, start/1, start/2, stop/1, load/1]).

get_env(_) -> undefined.
get_env(App, Key) -> case persistent_term:get({?MODULE, App, Key}, undefined) of {value, V} -> {ok, V}; undefined -> undefined end.
get_env(App, Key, Default) -> case get_env(App, Key) of {ok, V} -> V; undefined -> Default end.
get_all_env() -> [].
get_all_env(_) -> [].
set_env(App, Key, Value) -> persistent_term:put({?MODULE, App, Key}, {value, Value}).
set_env(App, Key, Value, _) -> set_env(App, Key, Value).
unset_env(App, Key) -> persistent_term:erase({?MODULE, App, Key}), ok.
get_application() -> undefined.
get_application(_) -> undefined.
get_key(_) -> undefined.
get_key(_, _) -> undefined.
get_supervisor(_) -> undefined.
loaded_applications() -> [].
which_applications() -> [].
ensure_started(App) -> start(App).
ensure_started(App, _) -> start(App).
ensure_all_started(App) -> case start(App) of ok -> {ok, []}; {error, _} = E -> E end.
ensure_all_started(App, _) -> ensure_all_started(App).
start(App) when App =:= kernel; App =:= stdlib; App =:= compiler -> ok;
start(App) -> load(App).
start(App, _) -> start(App).
stop(App) -> {error, {not_started, App}}.
load(App) -> {error, {"no such file or directory", atom_to_list(App) ++ ".app"}}.
