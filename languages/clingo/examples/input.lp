% Who works when? The field Input says who cannot come on which
% day. With the argument 0, clingo gives every roster.
#const shifts = 3.   % at most, for each person

day(1,mon; 2,tue; 3,wed; 4,thu; 5,fri; 6,sat; 7,sun).
person(ada; ben; cleo; dan; eva).
#defined cannot/2.

% Two people work each day.
{ works(D,Day,P) : person(P) } = 2 :- day(D,Day).

:- works(_,Day,P), cannot(P,Day).
:- person(P), { works(_,_,P) } > shifts.

% Nobody works two days in a row.
:- works(D,_,P), works(D+1,_,P).

#show works/3.
