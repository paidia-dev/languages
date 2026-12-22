% Three colours for six countries, so that no two neighbours look alike.
% clingo stops at the first way it finds; the argument 0 asks for all of them.
country(1..6).
border(1,2; 1,3; 1,4; 2,4; 2,5; 2,6; 3,4; 3,5; 4,5; 5,6).

colour(red; green; blue).

% Each country gets one colour.
{ paint(X,C) : colour(C) } = 1 :- country(X).

% Neighbours must differ.
:- border(X,Y), paint(X,C), paint(Y,C).

#show paint/2.
