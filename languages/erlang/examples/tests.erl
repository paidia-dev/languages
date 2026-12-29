%% Your code: Check runs the exercise's tests on it. Rock blunts scissors,
%% scissors cut paper, and paper wraps rock.
-module(hands).
-export([main/1, winner/2]).

winner(Same, Same) -> nobody;
winner(rock, scissors) -> first;
winner(scissors, paper) -> first;
winner(paper, rock) -> first;
winner(_, _) -> second.

main(_) ->
    io:format("~p~n", [winner(paper, scissors)]).
