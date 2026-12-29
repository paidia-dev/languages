%% The whispering game: a sentence goes from ear to ear, and everybody hears
%% one word of it wrong. Every child is a process, and all that they have of
%% each other is messages. Add a child of your own to the list.
-module(whispers).
-export([main/0]).

children() ->
    [{"Ada", "house", "mouse"},
     {"Ben", "aunt", "ant"},
     {"Cleo", "sea", "tea"},
     {"Dan", "mouse", "blouse"},
     {"Eve", "by", "in"}].

child({Name, Word, Wrong}, Next) ->
    receive
        {whisper, Sentence} ->
            Heard = [case W of Word -> Wrong; _ -> W end || W <- Sentence],
            io:format("~-5s~s~n", [Name, lists:join(" ", Heard)]),
            Next ! {whisper, Heard}
    end.

main() ->
    %% From the last child to the first: each has to know who is next.
    Join = fun(Child, Next) -> spawn(fun() -> child(Child, Next) end) end,
    First = lists:foldr(Join, self(), children()),
    First ! {whisper, ["my", "aunt", "has", "a", "house", "by", "the", "sea"]},
    receive
        {whisper, Last} -> io:format("~nOut loud: ~s!~n", [lists:join(" ", Last)])
    end.
