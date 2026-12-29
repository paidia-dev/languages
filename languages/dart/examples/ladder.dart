import 'dart:collection';

// From COLD to WARM: change one letter at a time, and every step has to be a word.
const words =
    'bold bolt bond card cord cold colt cord core corn cart fold ford gold hard '
    'told ward ware warm warn warp wart wand word work worm wore';

bool near(String a, String b) =>
    [for (var i = 0; i < a.length; i++) if (a[i] != b[i]) i].length == 1;

/// The shortest way: whoever is reached first is reached by the fewest steps.
List<String>? ladder(String from, String to) {
  final ways = Queue.of([
    [from],
  ]);
  final left = words.split(' ').toSet()..remove(from);
  while (ways.isNotEmpty) {
    final way = ways.removeFirst();
    if (way.last == to) return way;
    for (final word in left.where((word) => near(word, way.last)).toList()) {
      left.remove(word);
      ways.add([...way, word]);
    }
  }
  return null;
}

void main() {
  final way = ladder('cold', 'warm');
  if (way == null) return print('No way with these words.');
  for (final (step, word) in way.indexed) {
    // The letter that is new stands out.
    final shown = [
      for (final (i, letter) in word.split('').indexed)
        step > 0 && way[step - 1][i] != letter ? letter.toUpperCase() : letter,
    ];
    print('$step  ${shown.join(' ')}');
  }
}
