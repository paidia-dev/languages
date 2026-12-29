% All birds fly but the penguins. That is what is meant, but the
% rule does not say that X is a bird, and clingo asks: which X?
bird(tweety; tux).
penguin(tux).
flies(X) :- not penguin(X).
