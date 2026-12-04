% Family relations. Each `?- Goal.` is a query: its answers appear as a table,
% one row per answer.

parent(tom, bob).
parent(tom, liz).
parent(bob, ann).
parent(bob, pat).
parent(pat, jim).

grandparent(X, Z) :- parent(X, Y), parent(Y, Z).

ancestor(X, Y) :- parent(X, Y).
ancestor(X, Z) :- parent(X, Y), ancestor(Y, Z).

sibling(X, Y) :- parent(P, X), parent(P, Y), X \= Y.

?- parent(tom, Child).
?- grandparent(tom, Who).
?- ancestor(Who, jim).
?- sibling(ann, Sibling).
?- parent(jim, _).
