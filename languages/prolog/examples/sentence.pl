% A grammar that says how a sentence is built. This one has two readings:
% does Ada look through the telescope, or does Boris carry it?

% Terms are drawn as trees, as in SWISH.
:- use_rendering(svgtree).

sentence(s(NP, VP)) --> noun_phrase(NP), verb_phrase(VP).

noun_phrase(NP) --> thing(NP).
noun_phrase(np(NP, PP)) --> thing(NP), with(PP).

thing(np(Name)) --> [Name], { member(Name, [ada, boris]) }.
thing(np(det(a), n(Noun))) --> [a, Noun], { member(Noun, [telescope, dog]) }.

verb_phrase(vp(V, NP)) --> verb(V), noun_phrase(NP).
verb_phrase(vp(V, NP, PP)) --> verb(V), noun_phrase(NP), with(PP).

verb(v(Verb)) --> [Verb], { member(Verb, [sees, hears]) }.

with(pp(p(with), NP)) --> [with], noun_phrase(NP).

?- phrase(sentence(Tree), [ada, sees, boris, with, a, telescope]).
