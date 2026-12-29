import 'dart:io';

/// A round of golf: each line of the input is a hole, its par and the strokes it took.
/// The first argument is the player's name.
void main(List<String> arguments) {
  final name = arguments.firstOrNull ?? 'You';
  var score = 0, hole = 0;

  for (String? line; (line = stdin.readLineSync()) != null;) {
    if (line!.split(' ').map(int.tryParse).toList() case [final par?, final strokes?]) {
      hole++;
      score += strokes - par;
      final word = switch (strokes - par) {
        _ when strokes == 1 => 'a hole in one!',
        -3 => 'albatross',
        -2 => 'eagle',
        -1 => 'birdie',
        0 => 'par',
        1 => 'bogey',
        2 => 'double bogey',
        _ => 'forget it',
      };
      print('hole $hole  par $par  ${'●' * strokes} $word');
    } else {
      stderr.writeln('Not a par and a number of strokes: $line');
    }
  }
  final result = switch (score) {
    0 => 'exactly par',
    < 0 => '${-score} under par',
    _ => '$score over par',
  };
  print('$name: $result');
}
