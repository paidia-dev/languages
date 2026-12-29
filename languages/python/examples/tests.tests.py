import unittest


def test_a_quarter_of_a_minute():
    assert pulse(18, 15) == 72


def test_a_whole_minute_needs_no_sum():
    assert pulse(64, 60) == 64


class PulseTest(unittest.TestCase):
    def test_round(self):
        """nobody has half a beat"""
        self.assertEqual(pulse(11, 10), 66)
        self.assertEqual(pulse(10, 7), 86)
