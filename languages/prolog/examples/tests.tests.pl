:- use_module(library(plunit)).

:- begin_tests(blackjack).

test(ace_and_king, Best == 21) :-
    best([ace, king], Best).

test(an_ace_can_count_one, Best == 18) :-
    best([ace, 7, queen], Best).

test(one_ace_of_each_kind, Best == 21) :-
    best([ace, 9, ace], Best).

test(too_much_is_lost, fail) :-
    best([king, queen, 2], _).

:- end_tests(blackjack).
