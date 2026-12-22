% clingo must be able to list the values of every variable. Nothing here says
% which X there are: `not' alone does not.
bird(tweety; tux).
penguin(tux).
flies(X) :- not penguin(X).
