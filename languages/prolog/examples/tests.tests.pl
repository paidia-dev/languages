:- use_module(library(plunit)).

:- begin_tests(total).

test(adds_the_numbers, Sum == 6) :-
    total([1, 2, 3], Sum).

test(order_does_not_matter, Sum1 == Sum2) :-
    total([1, 2, 3], Sum1),
    total([3, 1, 2], Sum2).

test(nothing_is_zero, Sum == 0) :-
    total([], Sum).

:- end_tests(total).
