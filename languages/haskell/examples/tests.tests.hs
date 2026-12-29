import Test.HUnit

tests :: Test
tests =
  test
    [ "without luck the pins are the score" ~: 20 ~=? score (replicate 20 1),
      "a spare counts the next throw again" ~: 16 ~=? score ([5, 5, 3] ++ replicate 17 0),
      "a perfect game is 300" ~: 300 ~=? score (replicate 12 10)
    ]
