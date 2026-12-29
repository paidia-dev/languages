require "minitest/autorun"

class StreakTest < Minitest::Test
  def test_the_longest_of_several
    assert_equal 4, longest_streak("xx.xxxx.x")
  end

  def test_a_streak_at_the_end_counts
    assert_equal 3, longest_streak("x..xxx")
  end

  def test_nobody_trained
    assert_equal 0, longest_streak(".....")
  end
end
