% Somebody broke the vase. Four children were in the room, and
% only one of them tells the truth. Who was it?

% What each of them says is a goal, so it can be called.
says(ben,   Who, Who = carla).
says(carla, Who, Who = dan).
says(dan,   Who, Who \= dan).
says(eva,   Who, Who \= eva).

broke_it(Who, Truthful) :-
    member(Who, [ben, carla, dan, eva]),
    aggregate_all(count, (says(_, Who, Claim), Claim), Truthful).

?- broke_it(Who, 1).
?- says(Speaker, eva, Claim), Claim.

% And if only one of them lies?
?- broke_it(Who, 3).
