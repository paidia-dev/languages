% The queens of a chess board. The input has the queens that stand already;
% the arguments give the size of the board and ask for every answer set.
#const n = 4.

{ queen(X,Y) : Y = 1..n } = 1 :- X = 1..n.
queen(X,Y) :- given(X,Y).

:- queen(X,Y), queen(Z,Y), X < Z.
:- queen(X,Y), queen(Z,W), X < Z, |X-Z| = |Y-W|.

#defined given/2.
#show queen/2.
