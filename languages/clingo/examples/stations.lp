% The fewest fire stations, so that each village has one itself or next door.
% The output Graph draws the roads. The villages with a station stand out.
node(aspen; birch; cedar; elder; hazel; linden; maple; rowan; willow).
edge(aspen,birch; aspen,cedar; birch,elder; cedar,elder; cedar,hazel;
     elder,linden; hazel,maple; linden,maple; linden,rowan; maple,willow).

% A road goes both ways.
near(X,Y) :- edge(X,Y).
near(X,Y) :- edge(Y,X).

{ station(X) : node(X) }.
:- node(X), not station(X), not station(Y) : near(X,Y).

#minimize { 1,X : station(X) }.

% What the graph is made of: its nodes, its edges, and how a node looks.
#show station/1.
#show node/1.
#show edge/2.
#show attr(node,X,style,bold) : station(X).
