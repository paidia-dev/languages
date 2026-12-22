:- module(broken, [fetch/1]).
:- use_module(library(nothere)).

fetch(X) :- nothere(X).
