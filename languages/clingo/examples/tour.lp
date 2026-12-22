% The shortest tour through six cities. clingo finds better and better ones,
% and then proves that there is none better than the last.
road(1,2,2; 1,3,3; 1,4,1; 2,4,2; 2,5,2; 2,6,4; 3,4,2; 3,5,2; 3,6,3; 4,5,2; 5,6,1).

% A road goes both ways.
cost(X,Y,C) :- road(X,Y,C).
cost(X,Y,C) :- road(Y,X,C).
city(X) :- cost(X,_,_).

% One way out of each city, and one way in.
{ go(X,Y) : cost(X,Y,_) } = 1 :- city(X).
{ go(X,Y) : cost(X,Y,_) } = 1 :- city(Y).

% From the first city, all others are reached.
reached(Y) :- go(1,Y).
reached(Y) :- reached(X), go(X,Y).
:- city(X), not reached(X).

#minimize { C,X,Y : go(X,Y), cost(X,Y,C) }.
#show go/2.
