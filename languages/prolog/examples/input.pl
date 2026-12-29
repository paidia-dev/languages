% Eliza, the therapist of 1966. Say something to her in the field
% Input, a line at a time. The first argument is your name.

rule([you, am | Rest], "How long have you been", Rest, "?").
rule([you, want | Rest], "What would you do with", Rest, "?").
rule(Said, "Tell me more about your", [Who], ".") :-
    append(_, [your, Who | _], Said).
rule([because | _], "Is that the real reason", [], "?").
rule(_, "Please go on", [], ".").

% She turns the words round: my work is your work.
turned(Word, Other) :- member(Word-Other, [i-you, me-you, my-your]), !.
turned(Word, Word).

answer(Line) :-
    string_lower(Line, Lower),
    split_string(Lower, " ", ".,!?", Parts),
    maplist([Part, Word]>>( atom_string(Atom, Part), turned(Atom, Word) ),
            Parts, Said),
    once(rule(Said, Start, Rest, End)),
    atomic_list_concat([Start | Rest], ' ', Reply),
    format("> ~w~n~w~w~n", [Line, Reply, End]).

talk :-
    read_line_to_string(user_input, Line),
    (   Line == end_of_file
    ->  true
    ;   answer(Line), talk
    ).

:- current_prolog_flag(argv, [_ | Arguments]),
   ( Arguments = [Name | _] -> true ; Name = stranger ),
   format("Hello, ~w. How do you feel today?~n", [Name]),
   talk.
