% A clause with a syntax error is skipped; the rest of the program still loads.

likes(mary, wine).
likes(john, X) :- likes(X, wine.
likes(sue, tea).

?- likes(Who, wine).
?- likes(sue, What).
