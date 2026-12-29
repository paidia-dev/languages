-module(hands_tests).
-include_lib("eunit/include/eunit.hrl").

rock_blunts_scissors_test() ->
    ?assertEqual(first, hands:winner(rock, scissors)).

order_test_() ->
    [{"it matters who is first", ?_assertEqual(second, hands:winner(scissors, rock))},
     {"the same hand wins nothing", ?_assertEqual(nobody, hands:winner(paper, paper))}].
