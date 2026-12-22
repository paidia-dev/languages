:- module(polite, [greet/2]).

%!  greet(+Name, -Text) is det.
%
%   Text greets Name.
greet(Name, Text) :-
    format(string(Text), 'Good day, ~w!', [Name]).
