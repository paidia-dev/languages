% Unicode text with SWI-Prolog 11's libraries: normal forms (library(unicode))
% and character names (library(uniname)).

:- use_module(library(unicode)).
:- use_module(library(uniname)).

% "é" composed is one code point; decomposed, an "e" and a combining accent.
?- unicode_nfd("é", D), string_codes(D, Codes),
   format("decomposed: ~w~n", [Codes]).

?- forall(member(C, `λ→`),
          ( unicode_name(C, Name), format("~c  ~w~n", [C, Name]) )).

% The version as a number: 110003 is 11.0.3.
?- current_prolog_flag(version, V), V >= 110000.
