% Which exams can be on the same day, if nobody may have two on
% one day? And how few days are enough?
takes(anna,  (maths; physics; music)).
takes(ben,   (maths; biology; french)).
takes(chloe, (physics; biology; art)).
takes(deniz, (history; music; art)).
takes(emil,  (history; french; sport)).

% Each exam gets one of five days.
{ day(D,E) : D = 1..5 } = 1 :- takes(_,E).

% No two of the exams that somebody takes are on one day.
:- takes(P,E), takes(P,F), E < F, day(D,E), day(D,F).

#minimize { 1,D : day(D,_) }.

% The days that are used come first.
:- day(D,_), D > 1, not day(D-1,_).

#show day/2.
