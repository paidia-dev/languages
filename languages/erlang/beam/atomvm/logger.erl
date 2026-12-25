%% SPDX-License-Identifier: MIT OR Apache-2.0
%% Fills a gap of AtomVM 0.7.0, whose `logger' lacks what OTP's modules call: what OTP and a program log is
%% written at once, as the default handler of `erl' writes it.
-module(logger).
-export([allow/2, macro_log/3, macro_log/4, macro_log/5, log/2, log/3, log/4, emergency/1, emergency/2, emergency/3, alert/1, alert/2, alert/3,
    critical/1, critical/2, critical/3, error/1, error/2, error/3, warning/1, warning/2, warning/3, notice/1, notice/2, notice/3,
    info/1, info/2, info/3, debug/1, debug/2, debug/3, set_primary_config/2, get_primary_config/0, set_process_metadata/1, get_process_metadata/0,
    update_process_metadata/1, unset_process_metadata/0, compare_levels/2, timestamp/0, format_report/1, format_otp_report/1, filter_stacktrace/2]).

emergency(A) -> log(emergency, A). emergency(A, B) -> log(emergency, A, B). emergency(A, B, C) -> log(emergency, A, B, C).
alert(A) -> log(alert, A). alert(A, B) -> log(alert, A, B). alert(A, B, C) -> log(alert, A, B, C).
critical(A) -> log(critical, A). critical(A, B) -> log(critical, A, B). critical(A, B, C) -> log(critical, A, B, C).
error(A) -> log(error, A). error(A, B) -> log(error, A, B). error(A, B, C) -> log(error, A, B, C).
warning(A) -> log(warning, A). warning(A, B) -> log(warning, A, B). warning(A, B, C) -> log(warning, A, B, C).
notice(A) -> log(notice, A). notice(A, B) -> log(notice, A, B). notice(A, B, C) -> log(notice, A, B, C).
info(A) -> log(info, A). info(A, B) -> log(info, A, B). info(A, B, C) -> log(info, A, B, C).
debug(A) -> log(debug, A). debug(A, B) -> log(debug, A, B). debug(A, B, C) -> log(debug, A, B, C).

allow(Level, _Module) -> value(Level) =< value(level()).
level() -> persistent_term:get({?MODULE, level}, notice).
set_primary_config(level, L) -> value(L), persistent_term:put({?MODULE, level}, L);
set_primary_config(K, _) -> erlang:error({not_supported_by_atomvm, {?MODULE, set_primary_config, K}}).
get_primary_config() -> #{level => level()}.
compare_levels(A, B) -> X = value(A), Y = value(B), if X < Y -> gt; X > Y -> lt; true -> eq end.
value(L) -> maps:get(L, #{none => -1, emergency => 0, alert => 1, critical => 2, error => 3, warning => 4, notice => 5, info => 6, debug => 7, all => 10}).
filter_stacktrace(M, Stack) -> lists:takewhile(fun(Call) -> element(1, Call) =/= M end, Stack).
timestamp() -> os:system_time(microsecond).
set_process_metadata(M) -> put('$logger_metadata$', M), ok.
update_process_metadata(M) -> set_process_metadata(maps:merge(case get_process_metadata() of undefined -> #{}; O -> O end, M)).
get_process_metadata() -> get('$logger_metadata$').
unset_process_metadata() -> erase('$logger_metadata$'), ok.
format_otp_report(#{label := _, report := R}) -> format_report(R);
format_otp_report(R) -> format_report(R).
format_report(R) when is_map(R) -> format_report(maps:to_list(R));
format_report([]) -> {"~tp", [[]]};
format_report(R) ->
    case text(R) of
        true -> {"~ts", [R]};
        false ->
            {Formats, Args} = lists:unzip([case E of {K, V} -> {case text(V) of true -> "    ~tp: ~ts"; false -> "    ~tp: ~tp" end, [K, V]}; _ -> {"    ~tp", [E]} end || E <- R]),
            {lists:append(lists:join("\n", Formats)), lists:append(Args)}
    end.
text(L) -> try lists:flatten(L) of [] -> false; Flat -> io_lib:printable_unicode_list(Flat) catch _:_ -> false end.

macro_log(Loc, Level, M) -> put(Level, message(M), Loc, #{}).
macro_log(Loc, Level, F, A) when is_function(F, 1) -> put(Level, message(F(A)), Loc, #{});
macro_log(Loc, Level, R, M) when is_map(M), is_map(R); is_map(M), is_tuple(hd(R)) -> put(Level, {report, R}, Loc, M);
macro_log(Loc, Level, S, M) when is_map(M) -> put(Level, message(S), Loc, M);
macro_log(Loc, Level, F, A) -> put(Level, {F, A}, Loc, #{}).
macro_log(Loc, Level, F, A, M) when is_function(F, 1) -> put(Level, message(F(A)), Loc, M);
macro_log(Loc, Level, F, A, M) -> put(Level, {F, A}, Loc, M).
log(Level, M) -> put(Level, message(M), #{}, #{}).
log(Level, F, A) when is_function(F, 1) -> put(Level, message(F(A)), #{}, #{});
log(Level, S, M) when is_map(M) -> put(Level, message(S), #{}, M);
log(Level, F, A) -> put(Level, {F, A}, #{}, #{}).
log(Level, F, A, M) when is_function(F, 1) -> put(Level, message(F(A)), #{}, M);
log(Level, F, A, M) -> put(Level, {F, A}, #{}, M).

message(R) when is_map(R) -> {report, R};
message([{_, _} | _] = R) -> {report, R};
message(S) -> {string, S}.

put(Level, Msg, Loc, Meta) ->
    case allow(Level, none) of
        true ->
            Process = case get_process_metadata() of P when is_map(P) -> P; _ -> #{} end,
            All = maps:merge(maps:merge(#{pid => self(), gl => group_leader(), time => timestamp()}, maps:merge(Loc, Process)), Meta),
            Text = logger_formatter:format(#{level => Level, msg => Msg, meta => All}, #{legacy_header => true, single_line => false}),
            io:put_chars(standard_error, Text), ok;
        false -> ok
    end.
