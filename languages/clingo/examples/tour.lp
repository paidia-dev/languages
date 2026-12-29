% To seven capitals and home again: in which order is the flight
% shortest? clingo finds better and better round trips, and then
% proves that none is shorter than the last.
km(berlin,lisbon,2310; berlin,london,930; berlin,oslo,840;
   berlin,paris,880; berlin,rome,1180; berlin,vienna,520;
   lisbon,london,1580; lisbon,oslo,2740; lisbon,paris,1450;
   lisbon,rome,1860; lisbon,vienna,2300; london,oslo,1150;
   london,paris,340; london,rome,1430; london,vienna,1240;
   oslo,paris,1340; oslo,rome,2010; oslo,vienna,1350;
   paris,rome,1110; paris,vienna,1030; rome,vienna,760).

% It is as far back as there.
way(X,Y,N) :- km(X,Y,N).
way(X,Y,N) :- km(Y,X,N).
city(X) :- way(X,_,_).

% One flight leaves each city, and one arrives there.
{ fly(X,Y) : way(X,Y,_) } = 1 :- city(X).
{ fly(X,Y) : way(X,Y,_) } = 1 :- city(Y).

% It is a single trip: from Berlin, all cities are reached.
reached(Y) :- fly(berlin,Y).
reached(Y) :- reached(X), fly(X,Y).
:- city(X), not reached(X).

#minimize { N,X,Y : fly(X,Y), way(X,Y,N) }.

% The graph: each flight, with its kilometres.
#show fly/2.
#show edge((X,Y)) : fly(X,Y).
#show attr(edge,(X,Y),label,N) : fly(X,Y), way(X,Y,N).
