%% A script needs no `-module': `main/1' gets the arguments.
main(Names) ->
    [io:format("Hello, ~ts!~n", [Name]) || Name <- Names],
    count(0).

%% The standard input, a line at a time.
count(N) ->
    case io:get_line("") of
        eof -> io:format("~p lines~n", [N]);
        Line -> io:format("~2w ~ts", [N + 1, Line]), count(N + 1)
    end.
