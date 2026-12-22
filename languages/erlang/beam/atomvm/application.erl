%% SPDX-License-Identifier: MIT OR Apache-2.0
%% Fills a gap of AtomVM 0.7.0: its `application' is not what OTP's modules call. There are the library's
%% own three and no others; a program's settings are kept. A function that is not here is an error.
-module(application).
-export([get_env/1, get_env/2, get_env/3, get_all_env/0, set_env/3, set_env/4, unset_env/2, get_application/0,
    ensure_started/1, ensure_started/2, ensure_all_started/1, ensure_all_started/2, start/1, start/2, stop/1, load/1]).
-define(HERE(App), App =:= kernel; App =:= stdlib; App =:= compiler).

%% The caller's process is of no application.
get_env(_) -> undefined.
get_all_env() -> [].
get_application() -> undefined.
get_env(App, Key) -> case persistent_term:get({?MODULE, App, Key}, undefined) of {value, V} -> {ok, V}; undefined -> undefined end.
get_env(App, Key, Default) -> case get_env(App, Key) of {ok, V} -> V; undefined -> Default end.
set_env(App, Key, Value) -> persistent_term:put({?MODULE, App, Key}, {value, Value}).
%% Its options are about a server and a file that are not here.
set_env(App, Key, Value, _) -> set_env(App, Key, Value).
unset_env(App, Key) -> persistent_term:erase({?MODULE, App, Key}), ok.
ensure_started(App) -> case start(App) of {error, {already_started, App}} -> ok; E -> E end.
ensure_started(App, _) -> ensure_started(App).
ensure_all_started(App) when is_atom(App) -> ensure_all_started([App]);
ensure_all_started(Apps) -> case [{A, E} || A <- Apps, {error, E} <- [ensure_started(A)]] of [] -> {ok, []}; [E | _] -> {error, E} end.
ensure_all_started(Apps, _) -> ensure_all_started(Apps).
%% What its type says of its end does not come up: none starts.
start(App, _) -> start(App).
start(App) when ?HERE(App) -> {error, {already_started, App}};
start(App) -> load(App).
stop(App) when App =/= kernel, App =/= stdlib, App =/= compiler -> {error, {not_started, App}}.
load(App) when ?HERE(App) -> {error, {already_loaded, App}};
load(App) -> {error, {"no such file or directory", atom_to_list(App) ++ ".app"}}.
