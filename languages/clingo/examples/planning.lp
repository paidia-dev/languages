% Three jugs of 8, 5 and 3 litres, and no marks on them. The first
% is full: pour until one jug holds exactly 4 litres.
% Each step is solved by itself, until there is an answer set.
#include <incmode>.

#program base.
#show.
#defined moved/4.
jug(a,8; b,5; c,3).
holds(a,8,0; b,0,0; c,0,0).

#program step(t).
{ pour(A,B,t) : jug(A,_), jug(B,_), A != B } = 1.

% All there is goes over, or as much as there is room for.
moved(A,B,N,t) :- pour(A,B,t), holds(A,N,t-1), holds(B,M,t-1),
    jug(B,S), N <= S-M.
moved(A,B,S-M,t) :- pour(A,B,t), holds(A,N,t-1), holds(B,M,t-1),
    jug(B,S), N > S-M.
holds(A,N-K,t) :- moved(A,_,K,t), holds(A,N,t-1), K <= N.
holds(B,M+K,t) :- moved(_,B,K,t), holds(B,M,t-1), jug(B,S), M+K <= S.
holds(C,N,t) :- holds(C,N,t-1), pour(A,B,t), C != A, C != B.

#program check(t).
:- not holds(a,4,t), not holds(b,4,t), query(t).

% The graph: what the jugs hold, and what is poured into which.
#program step(t).
#show pour(A,B,t) : pour(A,B,t).
#show edge((t-1,t)) : t > 0.
#show attr(edge,(t-1,t),label,(A,B)) : pour(A,B,t).
#show attr(node,t,label,(N,M,K)) :
    holds(a,N,t), holds(b,M,t), holds(c,K,t).
#program base.
#show attr(node,0,label,(8,0,0)).
#show attr(graph,default,dir,forward).
