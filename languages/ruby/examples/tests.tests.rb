require "minitest/autorun"

class TotalTest < Minitest::Test
  def test_adds_the_numbers
    assert_equal 6, total([1, 2, 3])
  end

  def test_the_order_does_not_matter
    assert_equal total([1, 2, 3]), total([3, 1, 2])
  end

  def test_the_sum_of_nothing_is_zero
    assert_equal 0, total([])
  end
end
