% Standard input and the arguments are the fields below the code (`inputs`).
% read/1 takes one term, which ends with a full stop.

:- read(Term),
   (   Term == end_of_file
   ->  Name = world
   ;   Name = Term
   ),
   format("Hello, ~w!~n", [Name]).

:- current_prolog_flag(argv, [_|Arguments]),
   format("Arguments: ~q~n", [Arguments]).
