%% SPDX-License-Identifier: MIT OR Apache-2.0
%%
%% A device on a text, in Erlang's I/O protocol: the program's group leader, with the
%% reader's input; the file the preprocessor reads; and a place to print to.
-module(playground_io).
-export([open/1, open/2, close/1, mute/1, capture/1]).

%% The text, the characters read, those left, whether the reader is asked for more, and whether
%% a read answers a binary.
-record(device, {text, position = 0, left, asks = false, binary = false, write}).

%% A device that reads `Text' (characters), or, where that is `ask', a line of the reader's each time
%% it needs one, and hands what is written to `Write(Binary)'.
open(Text) -> open(Text, fun(_) -> ok end).
open(ask, Write) -> device(#device{text = "", left = "", asks = true, write = Write});
open(Text, Write) -> device(#device{text = Text, left = Text, write = Write}).
device(D) -> spawn_opt(fun() -> loop(D) end, playground_host:spawn_options()).

%% Everything asked for before has been done.
close(Io) -> tell(Io, close).
%% The same, and who asks for more waits for good: a process that outlives its program.
mute(Io) -> tell(Io, mute).
tell(Io, What) ->
    Ref = monitor(process, Io),
    Io ! {self(), Ref, What},
    receive
        {Ref, done} -> demonitor(Ref, [flush]), ok;
        {'DOWN', Ref, process, Io, _} -> ok
    end.

%% What `Print(Device)' prints.
capture(Print) ->
    Self = self(),
    Ref = make_ref(),
    Io = open("", fun(B) -> Self ! {Ref, B} end),
    Print(Io),
    close(Io),
    printed(Ref).
printed(Ref) -> receive {Ref, B} -> [B | printed(Ref)] after 0 -> [] end.

loop(D) ->
    receive
        {io_request, From, As, Request} ->
            {Reply, Next} = request(Request, D),
            From ! {io_reply, As, Reply},
            loop(Next);
        {file_request, From, As, Request} ->
            {Reply, Next} = file(Request, D),
            From ! {file_reply, As, Reply},
            loop(Next);
        {From, Ref, close} -> From ! {Ref, done};
        {From, Ref, mute} -> From ! {Ref, done}, receive after infinity -> ok end;
        _ -> loop(D)
    end.

file({position, At}, #device{text = Text} = D) when is_integer(At), At =< length(Text) ->
    {{ok, At}, D#device{position = At, left = lists:nthtail(At, Text)}};
file({position, cur}, D) -> {{ok, D#device.position}, D};
file(close, D) -> {ok, D};
file(_, D) -> {{error, enotsup}, D}.

request({put_chars, Encoding, Chars}, D) -> {put_chars(Encoding, Chars, D), D};
request({put_chars, Encoding, M, F, A}, D) ->
    {try put_chars(Encoding, apply(M, F, A), D) catch _:_ -> {error, F} end, D};
request({get_until, _, Prompt, M, F, A}, D) -> prompt(Prompt, D), get_until(M, F, A, [], D);
request({get_line, _, Prompt}, D) -> prompt(Prompt, D), {Line, Next} = line(D), {data(Line, D), Next};
request({get_chars, _, Prompt, N}, D) -> prompt(Prompt, D), {Chars, Next} = take(N, D), {data(Chars, D), Next};
request({requests, Rs}, D) -> requests(Rs, ok, D);
request(getopts, D) -> {[{binary, D#device.binary}, {encoding, unicode}], D};
request({setopts, Options}, D) ->
    {ok, D#device{binary = proplists:get_value(binary, Options, not lists:member(list, Options) andalso D#device.binary)}};
request({put_chars, Chars}, D) -> request({put_chars, latin1, Chars}, D);
request({put_chars, M, F, A}, D) -> request({put_chars, latin1, M, F, A}, D);
request({get_until, Prompt, M, F, A}, D) -> request({get_until, latin1, Prompt, M, F, A}, D);
request({get_line, Prompt}, D) -> request({get_line, latin1, Prompt}, D);
request({get_chars, Prompt, N}, D) -> request({get_chars, latin1, Prompt, N}, D);
request(_, D) -> {{error, enotsup}, D}.

requests([R | Rs], _, D) ->
    case request(R, D) of
        {{error, _}, _} = E -> E;
        {Reply, Next} -> requests(Rs, Reply, Next)
    end;
requests([], Reply, D) -> {Reply, D}.

put_chars(Encoding, Chars, #device{write = Write}) ->
    try unicode:characters_to_binary(Chars, Encoding, unicode) of
        Bytes when is_binary(Bytes) -> Write(Bytes), ok;
        _ -> {error, put_chars}
    catch
        _:_ -> {error, put_chars}
    end.

prompt('', _) -> ok;
prompt({format, F, A}, D) -> put_chars(unicode, io_lib:format(F, A), D);
prompt(P, D) when is_atom(P) -> put_chars(unicode, atom_to_list(P), D);
prompt(P, D) -> put_chars(unicode, P, D).

data(eof, _) -> eof;
data(Chars, #device{binary = true}) -> unicode:characters_to_binary(Chars);
data(Chars, _) -> Chars.

%% The reader's next line, or their end of the input. Who asks for it waits in a process of its own,
%% as other processes print meanwhile, and the program may end.
more(#device{left = Left} = D) ->
    Self = self(),
    Ref = make_ref(),
    spawn_opt(fun() -> Self ! {Ref, json:decode(playground_host:ask())} end, playground_host:spawn_options()),
    case answered(Ref, D) of
        null -> D#device{asks = false};
        Line -> D#device{left = Left ++ unicode:characters_to_list(Line) ++ "\n"}
    end.
answered(Ref, D) ->
    receive
        {Ref, Line} -> Line;
        {io_request, From, As, Request} when element(1, Request) =:= put_chars ->
            {Reply, D} = request(Request, D),
            From ! {io_reply, As, Reply},
            answered(Ref, D);
        {From, Asked, mute} -> From ! {Asked, done}, receive after infinity -> ok end
    end.

%% A read costs what it takes, not what is left after it.
line(#device{left = [], asks = true} = D) -> line(more(D));
line(#device{left = []} = D) -> {eof, D};
line(#device{left = Left} = D) -> line(Left, [], D).
line([$\n | Rest], Line, D) -> taken([$\n | Line], Rest, D);
line([C | Rest], Line, D) -> line(Rest, [C | Line], D);
line([], Line, D) -> taken(Line, [], D).

take(N, #device{left = Left, asks = true} = D) when length(Left) < N -> take(N, more(D));
take(_, #device{left = []} = D) -> {eof, D};
take(N, #device{left = Left} = D) -> take(N, Left, [], D).
take(N, [C | Rest], Chars, D) when N > 0 -> take(N - 1, Rest, [C | Chars], D);
take(_, Rest, Chars, D) -> taken(Chars, Rest, D).

taken(Reversed, Rest, #device{position = P} = D) ->
    {lists:reverse(Reversed), D#device{left = Rest, position = P + length(Reversed)}}.

%% Line by line, as a terminal gives it.
get_until(M, F, A, Continuation, D) ->
    {Line, Next} = line(D),
    try apply(M, F, [Continuation, Line | A]) of
        {done, Result, eof} -> {Result, Next};
        {done, Result, Rest} -> {Result, Next#device{left = Rest ++ Next#device.left, position = Next#device.position - length(Rest)}};
        {more, More} -> get_until(M, F, A, More, Next)
    catch
        _:_ -> {{error, F}, Next}
    end.
