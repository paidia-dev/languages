% Your code: Check runs the exercise's tests on it.
total([], 0).
total([First|Rest], Sum) :-
    total(Rest, Sum0),
    Sum is First + Sum0.

?- total([1, 2, 3], Sum).
