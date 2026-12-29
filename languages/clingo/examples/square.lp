% Five words that read the same across and down. One such square
% was scratched into a wall in Pompeii.
word(abuse; arepo; bread; ember; heart; house; opera; resin; river;
     rotas; sator; stone; tenet; trend; water).

% A function in Lua, for what clingo has not: a letter of a word.
#script (lua)
function letter(word, place)
  return clingo.Function(word.name:sub(place.number, place.number))
end
#end.

{ row(N,W) : word(W) } = 1 :- N = 1..5.

% The letter in row N and column M is that in row M and column N.
at(N,M,@letter(W,M)) :- row(N,W), M = 1..5.
:- at(N,M,L), not at(M,N,L).

#show row/2.
