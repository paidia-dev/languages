% The worth of a hand of blackjack: an ace counts 11 or 1, a picture
% 10, and more than 21 is lost. Check runs the exercise's tests on it.

counts(ace, 11).
counts(ace, 1).
counts(Picture, 10) :- member(Picture, [jack, queen, king]).
counts(Number, Number) :- integer(Number).

total([], 0).
total([Card | Cards], Sum) :-
    counts(Card, Value),
    total(Cards, Rest),
    Sum is Value + Rest.

best(Hand, Best) :-
    aggregate_all(max(Sum), ( total(Hand, Sum), Sum =< 21 ), Best).

?- total([ace, 9, ace], Sum).
?- best([ace, 9, ace], Best).
