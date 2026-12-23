import unittest


def test_sums_a_list():
    assert total([1, 2, 3]) == 6


def test_order_does_not_matter():
    assert total([3, 1, 2]) == total([1, 2, 3])


class TotalTest(unittest.TestCase):
    def test_nothing(self):
        """the sum of nothing is zero"""
        self.assertEqual(total([]), 0)
