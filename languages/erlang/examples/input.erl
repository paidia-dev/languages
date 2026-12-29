%% Spells what stands in the input, as pilots and people on the phone do.
%% A script needs no `-module': `main/1' gets the arguments.
main(_) ->
    case io:get_line("") of
        eof -> ok;
        Line ->
            [io:format("~ts~n", [spell(C)]) || C <- string:uppercase(string:trim(Line))],
            io:nl(),
            main([])
    end.

spell(C) when C >= $A, C =< $Z -> element(C - $A + 1, words());
spell($\s) -> "-";
spell(C) -> [C].

words() ->
    {"Alfa", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf", "Hotel", "India",
     "Juliett", "Kilo", "Lima", "Mike", "November", "Oscar", "Papa", "Quebec", "Romeo",
     "Sierra", "Tango", "Uniform", "Victor", "Whiskey", "X-ray", "Yankee", "Zulu"}.
