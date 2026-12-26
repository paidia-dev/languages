%% SPDX-License-Identifier: MIT OR Apache-2.0
%%
%% The Erlang side of the package, the same on both virtual machines: OTP's own
%% preprocessor, parser and compiler behind requests from the worker
%% (languages/erlang/machine.ts), which `playground_host' receives and answers.
%%
%%   check    the compiler's errors and warnings, without generating code
%%   run      compiles, loads and calls the program's `main'; with `tests', runs those of the
%%            page instead, a module of their own (playground_eunit)
%%   core     the program in Core Erlang
%%   asm      the program in BEAM assembly
%%
%% A request is a JSON object, and so is an answer. A program without `-module'
%% is read as an escript is: a module of its own, with `main' exported.
%%
%% Another language on the BEAM has a module of its own that answers, and shares the
%% loop and a program's run (`run/2').
-module(playground).
-export([serve/1, loop/1, start/0, answer/1, run/2, said/3]).

%% The file name of the text before the reader's code.
-define(HIDDEN, "hidden.erl").

%% The calling process serves requests for good, each answered by `Module:answer/1'.
serve(Module) ->
    ok = Module:start(),
    register(playground, self()),
    loop(Module).

loop(Module) ->
    {From, Json} = playground_host:next(),
    Request = json:decode(Json),
    Answer =
        try
            Module:answer(Request)
        catch
            Class:Reason:Stack ->
                #{error => text(io_lib:format("~p:~p~n~p", [Class, Reason, Stack]))}
        end,
    playground_host:reply(From, json:encode(Answer)),
    ?MODULE:loop(Module).

start() -> ok.

answer(#{<<"do">> := <<"check">>} = R) ->
    {Forms, File} = forms(R),
    %% The compiler's warnings come from its passes up to Core Erlang.
    case compile(Forms, File, [to_core]) of
        {error, Es, Ws} -> #{diagnostics => diagnostics(File, 1, Es) ++ diagnostics(File, 2, Ws)};
        {ok, _, _, Ws} -> #{diagnostics => diagnostics(File, 2, Ws)}
    end;
answer(#{<<"do">> := <<"core">>} = R) ->
    listing(R, [to_core], fun(Core) -> core_pp:format(cerl_trees:map(fun located/1, Core)) end);
answer(#{<<"do">> := <<"asm">>} = R) ->
    listing(R, [to_asm | playground_host:options(asm)], fun(Code) ->
        playground_io:capture(fun(Io) -> beam_listing:module(Io, Code) end)
    end);
%% The tests see every function of the program, exported or not.
answer(#{<<"do">> := <<"run">>, <<"tests">> := Tests, <<"mark">> := Mark} = R) ->
    load(R, [export_all, nowarn_export_all], fun(Program, _) ->
        tests(Program, #{<<"text">> => Tests, <<"file">> => <<"tests.erl">>}, Mark)
    end);
answer(#{<<"do">> := <<"run">>, <<"stdin">> := Stdin, <<"argv">> := Argv} = R) ->
    Arguments = [unicode:characters_to_list(A) || A <- Argv],
    load(R, [], fun(Module, File) ->
        start(Module, File, Stdin, Arguments)
    end).

listing(R, Options, Print) ->
    {Forms, File} = forms(R),
    case compile(Forms, File, Options) of
        {error, Es, Ws} ->
            #{status => compile, diagnostics => diagnostics(File, 1, Es) ++ diagnostics(File, 2, Ws), text => messages(Es)};
        {ok, _, Code, _} ->
            #{status => ok, text => text(Print(Code))}
    end.

%% A node of Core Erlang without the compiler's notes, but for the line of a step of the reader's.
located(Node) ->
    Steps = [clause, 'fun', call, apply, primop, 'case', 'try', 'receive'],
    Own = lists:member(cerl:type(Node), Steps) andalso not lists:member({file, ?HIDDEN}, cerl:get_ann(Node)),
    Lines = [A || Own, A <- cerl:get_ann(Node), is_integer(A) orelse is_tuple(A) andalso is_integer(element(1, A))],
    cerl:set_ann(Node, Lines).

%%% Reading and compiling

%% The text a page puts before the reader's code is a file of its own to the compiler, so each
%% counts its lines from its own start, in messages and stack traces too.
forms(#{<<"text">> := Text, <<"hidden">> := Hidden, <<"file">> := Name} = R) ->
    Parts = [<<"-file(\"">>, ?HIDDEN, <<"\", 0).\n">>, Hidden, <<"\n-file(\"">>, Name, <<"\", 0).\n">>, Text],
    forms(maps:remove(<<"hidden">>, R#{<<"text">> := unicode:characters_to_binary(Parts)}));
forms(#{<<"text">> := Text, <<"file">> := Path}) ->
    File = unicode:characters_to_list(Path),
    Io = playground_io:open(unicode:characters_to_list(Text)),
    Name = filename:basename(File, ".erl"),
    Macros = [{'MODULE', list_to_atom(Name), redefine}, {'MODULE_STRING', Name, redefine}],
    {ok, Epp} = epp:open([{name, File}, {fd, Io}, {location, {1, 1}}, {macros, Macros}]),
    Forms = epp:parse_file(Epp),
    epp:close(Epp),
    playground_io:close(Io),
    {module(Forms, list_to_atom(Name)), File}.

%% A module's name and exports for a program that has none.
module([{attribute, L, file, _} = First | Rest] = Forms, Name) ->
    case [x || {attribute, _, module, _} <- Forms] of
        [] ->
            Exports = lists:append([E || {attribute, _, export, E} <- Rest]),
            Mains = [{main, A} || {function, _, main, A, _} <- Rest, A < 2] -- Exports,
            [First, {attribute, L, module, Name}, {attribute, L, export, Mains} | Rest];
        _ -> Forms
    end;
module(Forms, _) -> Forms.

compile(Forms, File, Options) ->
    playground_host:compiled(
        compile:noenv_forms(Forms, [binary, return, no_spawn_compiler_process, {source, File}, {error_location, column} | Options])).

%% Compiles and loads the program, and starts it.
load(R, Options, Start) ->
    {Forms, File} = forms(R),
    case compile(Forms, File, playground_host:options(run) ++ Options) of
        {error, Es, Ws} ->
            #{status => compile, diagnostics => diagnostics(File, 1, Es) ++ diagnostics(File, 2, Ws), text => messages(Es)};
        {ok, Module, Beam, _} ->
            case playground_host:load(Module, File, Beam) of
                ok -> Start(Module, File);
                Refused ->
                    Lines = [line(L) || {attribute, L, module, _} <- Forms],
                    Said = case Refused of
                        {lacks, What} -> text(What);
                        %% In the library's place, it would break what uses that one, the compiler too.
                        reserved -> text(io_lib:format("the module ~ts is one of Erlang's own: name yours otherwise", [Module]))
                    end,
                    #{status => error, text => text([File, ": ", Said, "\n"]),
                        diagnostics => [#{line => L, column => 0, severity => 1, message => Said} || L <- Lines]}
            end
    end.

%% The errors of the program's own file and of the text before it; one in a file it includes
%% has no place here.
diagnostics(File, Severity, Lists) ->
    [
        #{line => line(L), column => column(L), severity => Severity, hidden => F =:= ?HIDDEN,
            message => text(case F of File -> Mod:format_error(D); _ -> [F, ": ", Mod:format_error(D)] end)}
     || {F, Es} <- Lists, {L, Mod, D} <- [place(F, File, E) || E <- Es]
    ].

place(F, File, {_, _, _} = E) when F =:= File; F =:= ?HIDDEN -> E;
place(_, _, {_, Mod, D}) -> {none, Mod, D};
place(_, _, {Mod, D}) -> {none, Mod, D}.

line({L, _}) -> L;
line(L) when is_integer(L) -> L;
line(_) -> 0.
column({_, C}) -> C;
column(_) -> 0.

%% As `erlc' prints them.
messages(Lists) ->
    text([
        [F, case L of none -> ""; {A, B} -> io_lib:format(":~w:~w", [A, B]); _ -> io_lib:format(":~w", [L]) end, ": ", Mod:format_error(D), "\n"]
     || {F, Es} <- Lists, {L, Mod, D} <- [place(F, F, E) || E <- Es]
    ]).

text(Chars) -> unicode:characters_to_binary(Chars).

%%% Running

start(Module, File, Stdin, Argv) ->
    case [A || A <- [{main, 0}, {main, 1}, {start, 0}], erlang:function_exported(Module, element(1, A), element(2, A))] of
        [] ->
            #{status => nothing, text => text(io_lib:format("~ts exports no main/0, main/1 or start/0: there is nothing to run.\n", [File]))};
        [{Function, Arity} | _] ->
            Args = case Arity of 0 -> []; 1 -> [Argv] end,
            outcome(run(fun() -> apply(Module, Function, Args) end, Stdin), File)
    end.

%% The page's tests, in the order of their file. What is wrong with them is not the reader's.
tests(Program, R, Mark) ->
    {Forms, File} = forms(R),
    case compile(Forms, File, playground_host:options(run) ++ [export_all, nowarn_export_all]) of
        {error, Es, _} ->
            [#{line := Line, message := Said} | _] = diagnostics(File, 1, Es),
            wrong([[io_lib:format("line ~w: ", [Line]) || Line > 0], Said]);
        {ok, Program, _, _} -> wrong(io_lib:format("the tests' module has the name of the program's, ~ts", [Program]));
        {ok, Module, Beam, _} ->
            case playground_host:load(Module, File, Beam) of
                ok ->
                    Names = [F || {function, _, F, 0, _} <- Forms, is_test(lists:reverse(atom_to_list(F)))],
                    outcome(run(fun() -> playground_eunit:run(Module, Names, Mark) end, ""), File);
                {lacks, What} -> wrong(What);
                reserved -> wrong(io_lib:format("the module ~ts is one of Erlang's own", [Module]))
            end
    end.

wrong(Said) -> #{status => error, tests => text(Said)}.

is_test("tset_" ++ _) -> true;
is_test("_tset_" ++ _) -> true;
is_test(_) -> false.

%% A program's run: `Fun' in a process of its own, whose input and output are the page's. `Stdin' is
%% a text, or `null' where the reader is asked for each line.
%% The virtual machine ends with it (output.ts), so nothing is put right here.
run(Fun, Stdin) ->
    Input = case Stdin of null -> ask; _ -> unicode:characters_to_list(Stdin) end,
    Io = playground_io:open(Input, fun(Bytes) -> playground_host:write(stdout, Bytes) end),
    playground_host:begin_run(Io),
    Self = self(),
    Run = make_ref(),
    {Pid, Ref} = spawn_opt(fun() ->
        group_leader(Io, self()),
        Self ! {Run, call(Fun)}
    end, [monitor | playground_host:spawn_options()]),
    Outcome = receive
        {Run, O} -> O;
        {halt, Status} -> {halt, Status};
        %% Killed by another process, or by a signal it does not trap.
        {'DOWN', Ref, process, Pid, Reason} -> {killed, Pid, Reason}
    end,
    playground_io:mute(Io),
    playground_host:end_run(),
    Outcome.

call(Fun) ->
    try Fun() of
        Value -> {returned, Value}
    catch
        Class:Reason:Stack -> {Class, Reason, program(Stack)}
    end.

%% The calls of the program: without this module's own at the bottom, and the host's.
%% AtomVM has the atom `out_of_memory' for a stack it had no room for.
program(Stack) when not is_list(Stack) -> [];
program(Stack) -> [F || F <- lists:takewhile(fun(F) -> element(1, F) =/= ?MODULE end, Stack), element(1, F) =/= playground_host].

outcome({returned, _}, _) -> #{status => ok};
outcome({halt, 0}, _) -> #{status => ok};
outcome({halt, S}, _) -> #{status => error, halted => S};
outcome({killed, _, Reason}, _) -> #{status => error, text => text(["** ", format(exit, Reason, []), "\n"])};
outcome({Class, Reason, Stack}, File) ->
    Text = text(format(Class, Reason, Stack)),
    Lines = program_lines(Stack, File),
    #{status => error, text => <<"** ", Text/binary, "\n">>,
        diagnostics => [#{line => L, column => 0, severity => 1, message => message(Text, File)} || L <- lists:sublist(Lines, 1)]}.

program_lines(Stack, File) ->
    [L || {_, _, _, I} <- Stack, proplists:get_value(file, I) =:= File, L <- [proplists:get_value(line, I)], is_integer(L), L > 0].

%% The exception without its calls, for its place in the text.
message(Text, File) ->
    [Message | _] = binary:split(Text, <<"\n     in ">>),
    [Said | _] = binary:split(Message, text([" (", File, ":"])),
    Said.

%% The lines of the program among an exception's calls, and its text without them.
said(Class, Reason, Stack) ->
    File = "main.erl",
    {program_lines(Stack, File), message(text(format(Class, Reason, Stack)), File)}.

%% The text of an exception, as Erlang's shell prints it.
format(Class, Reason, Stack) -> erl_error:format_exception(Class, Reason, Stack, #{column => 4}).
