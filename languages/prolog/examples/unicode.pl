% Two ways to write é: as one character, or as an e and its accent.
% They look the same, and are equal only once both have one form.

:- use_module(library(unicode)).
:- use_module(library(uniname)).

compared(X, Y) :-
    ( X == Y -> Verdict = equal ; Verdict = 'not equal' ),
    format("~w and ~w: ~w~n", [X, Y, Verdict]).

?- compared('caf\u00E9', 'cafe\u0301').
?- unicode_nfc('cafe\u0301', Composed), compared('caf\u00E9', Composed).

% Each character has a name.
?- forall(member(Code, `\u00E9λ→♞`),
          ( unicode_name(Code, Name), format("~c  ~w~n", [Code, Name]) )).
