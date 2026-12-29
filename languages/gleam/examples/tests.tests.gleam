import main

pub fn the_server_comes_first_test() {
  assert main.score(2, 0) == "thirty–love"
}

pub fn three_all_is_deuce_test() {
  assert main.score(3, 3) == "deuce"
}

pub fn two_points_ahead_win_test() {
  assert main.score(3, 5) == "game, receiver" as "from deuce"
}
