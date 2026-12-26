-module(total_tests).
-include_lib("eunit/include/eunit.hrl").

adds_the_numbers_test() ->
    ?assertEqual(6, total:total([1, 2, 3])).

order_test_() ->
    [{"the order does not matter", ?_assertEqual(total:total([1, 2, 3]), total:total([3, 1, 2]))},
     {"the sum of nothing is zero", ?_assertEqual(0, total:total([]))}].
