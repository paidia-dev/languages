import main

pub fn adds_the_numbers_test() {
  assert main.total([1, 2, 3]) == 6
}

pub fn order_does_not_matter_test() {
  assert main.total([1, 2, 3]) == main.total([3, 1, 2])
}

pub fn the_sum_of_nothing_is_zero_test() {
  assert main.total([]) == 0 as "an empty list"
}
