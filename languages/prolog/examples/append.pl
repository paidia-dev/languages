% append/3 relates three lists, so one definition runs in every direction.

?- append([1, 2], [3, 4], List).
?- append(Front, [3], [1, 2, 3]).
?- append(Front, Back, [a, b, c]).
?- append(_, [Last], [a, b, c]).

% What a goal prints comes before its answers.
?- forall(member(X, [1, 2, 3]), (Y is X * X, format("~w squared is ~w~n", [X, Y]))).
