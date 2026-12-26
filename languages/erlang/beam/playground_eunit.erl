%% SPDX-License-Identifier: MIT OR Apache-2.0
%%
%% A page's tests, by EUnit: tells the worker how each one ends. It is a listener of EUnit's, which
%% writes lines as `Report' of languages/checks.ts reads them, each after a mark that the program does
%% not know.
-module(playground_eunit).
-export([run/3]).
-export([start/1, init/1, handle_begin/3, handle_end/3, handle_cancel/3, terminate/2]).

%% Runs the functions of `Module' that are tests, in this order: `..._test' is one, `..._test_' gives some.
%% Each is in a process of its own, so that one whose process is killed does not take the others with it. A
%% test has 5 s of EUnit's own; the page has the limit here.
run(Module, Names, Mark) ->
    Gate = spawn_link(fun gate/0),
    Tests = [
        case lists:suffix("_", atom_to_list(F)) of
            %% Called in a process and a group of its own: where it fails, the tests after it run.
            true -> {atom_to_list(F), {spawn, {setup, fun() -> ok end, fun(_) -> Module:F() end}}};
            false -> {spawn, {atom_to_list(F), fun() -> begun(Gate, atom_to_list(F)), Module:F() end}}
        end
     || F <- Names
    ],
    case eunit:test({inorder, Tests}, [{scale_timeouts, 1000}, {report, {?MODULE, [{mark, Mark}, {gate, Gate}]}}]) of
        {error, Why} -> error(Why);
        _ -> say(Mark, "end", "")
    end.

%% EUnit tells that a test begins while it runs. A test that ends the virtual machine would be told of no
%% more, so each function waits until the worker knows its name.
gate() -> receive {wait, Name, Test} -> receive {begun, Name} -> Test ! {Name, begun} end, gate() end.
begun(Gate, Name) -> Gate ! {wait, Name, self()}, receive {Name, begun} -> ok end.

start(Options) -> eunit_listener:start(?MODULE, Options).

%% The mark, and the names of the groups around what runs, the innermost first.
init(Options) ->
    put(gate, proplists:get_value(gate, Options)),
    {proplists:get_value(mark, Options), []}.
terminate(_, _) -> ok.

handle_begin(group, Data, {Mark, Groups}) -> {Mark, [described(Data) | Groups]};
handle_begin(test, Data, {Mark, Groups} = St) ->
    say(Mark, "begin", named([name(Data) | Groups])),
    get(gate) ! {begun, name(Data)},
    St.

handle_end(group, _, St) -> left(St);
handle_end(test, Data, {Mark, _} = St) ->
    case proplists:get_value(status, Data) of
        ok -> say(Mark, "ok", "");
        {error, Exception} -> failed(Mark, Exception);
        {skipped, Why} -> say(Mark, "failed", io_lib:format("~tp", [Why]))
    end,
    St.

%% A group that could not run has a verdict of its own; `blame' is of one that another took along.
handle_cancel(group, Data, {Mark, Groups} = St) ->
    case proplists:get_value(reason, Data) of
        {abort, Why} ->
            say(Mark, "begin", named(Groups)),
            aborted(Mark, Why);
        _ -> ok
    end,
    left(St);
handle_cancel(test, Data, {Mark, Groups} = St) ->
    Ended = case proplists:get_value(reason, Data) of
        {exit, Reason} -> io_lib:format("its process ended: ~tp", [Reason]);
        _ -> "its process ended"
    end,
    %% A generator's tests share a process if they ask for none of their own, and EUnit tells of no other.
    Others = case lists:any(fun(Group) -> lists:suffix("_test_", Group) end, Groups) of
        true -> "; the tests after it in that process did not run";
        false -> ""
    end,
    say(Mark, "failed", [Ended, Others]),
    St.

left({Mark, [_ | Groups]}) -> {Mark, Groups}.

aborted(Mark, {instantiation_failed, Exception}) -> failed(Mark, Exception);
aborted(Mark, {Where, {Class, Reason, Stack}}) when is_atom(Where), is_list(Stack) ->
    failed(Mark, {Class, Reason, Stack}, [string:replace(atom_to_list(Where), "_", " ", all), ": "]);
aborted(Mark, {bad_test, _}) -> say(Mark, "failed", "it gives no test");
aborted(Mark, Why) -> say(Mark, "failed", io_lib:format("~tp", [Why])).

%% A test's own words, or its function's name. One of a generator is a fun, which has its line.
name(Data) ->
    case {described(Data), proplists:get_value(source, Data), proplists:get_value(line, Data)} of
        {"", {_, F, _}, Line} ->
            case atom_to_list(F) of
                "-" ++ _ when Line > 0 -> "line " ++ integer_to_list(Line);
                "-" ++ _ -> "test " ++ integer_to_list(lists:last(proplists:get_value(id, Data)));
                Name -> Name
            end;
        {Said, _, _} -> Said
    end.

described(Data) ->
    case proplists:get_value(desc, Data) of
        undefined -> "";
        Said -> unicode:characters_to_list(Said)
    end.

named(Inside) -> lists:join(" › ", [N || N <- lists:reverse(Inside), N =/= ""]).

failed(Mark, Exception) -> failed(Mark, Exception, "").
failed(Mark, {error, {Assert, [_ | _] = Info}, _} = Exception, Before) when is_atom(Assert) ->
    case proplists:is_defined(module, Info) of
        true ->
            {Said, Values} = why(Assert, Info),
            %% Where an exception came from that the assertion did not expect.
            case proplists:get_value(unexpected_exception, Info) of
                {Class, Reason, Stack} -> at(Mark, element(1, playground:said(Class, Reason, own(Stack))));
                undefined -> ok
            end,
            [say(Mark, Event, V) || {Event, V} <- Values],
            say(Mark, "failed", [Before, lists:join("\n", Said ++ comment(Info))]);
        false -> raised(Mark, Exception, Before)
    end;
failed(Mark, Exception, Before) -> raised(Mark, Exception, Before).

raised(Mark, {Class, Reason, Stack}, Before) ->
    {Lines, Text} = playground:said(Class, Reason, own(Stack)),
    at(Mark, Lines),
    say(Mark, "failed", [Before, Text]).

at(Mark, Lines) -> [say(Mark, "at", integer_to_list(L)) || L <- lists:sublist(Lines, 1)].

%% The calls without EUnit's own.
own(Stack) -> lists:takewhile(fun({M, _, _, _}) -> M =/= ?MODULE andalso not lists:prefix("eunit", atom_to_list(M)) end, Stack).

%% What an assertion of EUnit's says of itself, and its two values.
why(assertEqual, Info) -> {[], [expected(shown(expected, Info)), got(shown(value, Info))]};
why(assertMatch, Info) -> {[], [expected(proplists:get_value(pattern, Info)), got(shown(value, Info))]};
why(assertException, Info) ->
    {Said, Got} = case proplists:get_value(unexpected_exception, Info) of
        {Class, Reason, Stack} ->
            {[element(2, playground:said(Class, Reason, own(Stack)))], io_lib:format("~tp", [{Class, Reason}])};
        undefined -> {[], shown(unexpected_success, Info)}
    end,
    {Said, [expected(proplists:get_value(pattern, Info)), got(Got)]};
why(assert, Info) ->
    Got = case lists:keyfind(value, 1, Info) of
        {_, V} -> io_lib:format("~tp", [V]);
        false -> shown(not_boolean, Info)
    end,
    {[proplists:get_value(expression, Info)], [expected(shown(expected, Info)), got(Got)]};
why(Assert, Info) ->
    Rest = [io_lib:format("~ts: ~tp", [K, V]) || {K, V} <- Info, not lists:member(K, [module, line, expression, comment])],
    {[[atom_to_list(Assert), ": ", proplists:get_value(expression, Info, "")] | Rest], []}.

expected(Text) -> {"expected", Text}.
got(Text) -> {"got", Text}.
shown(Key, Info) -> io_lib:format("~tp", [proplists:get_value(Key, Info)]).
comment(Info) ->
    case proplists:get_value(comment, Info) of
        undefined -> [];
        Said -> [try unicode:characters_to_list(Said) of T when is_list(T) -> T; _ -> shown(comment, Info) catch _:_ -> shown(comment, Info) end]
    end.

say(Mark, Event, Text) ->
    Line = [case C of $\n -> "\\n"; $\\ -> "\\\\"; _ -> C end || C <- unicode:characters_to_list(Text)],
    playground_host:write(stderr, unicode:characters_to_binary([Mark, Event, " ", Line, "\n"])).
