/// A training that counts itself: each part comes when it is time for it.
/// A second lasts a millisecond here. Write 1000 for a real training.
const second = 1;

Stream<(String, int)> training({int rounds = 3}) async* {
  yield ('warm up', 60);
  for (var round = 1; round <= rounds; round++) {
    yield ('sprint $round', 30);
    if (round < rounds) yield ('walk', 45);
  }
  yield ('stretch', 90);
}

/// The clock: it hands on each part, waits until that is over, and adds up the time.
Stream<String> clock(Stream<(String, int)> parts) async* {
  var now = Duration.zero;
  await for (final (what, seconds) in parts) {
    final [_, minutes, rest] = '$now'.split('.').first.split(':');
    yield '$minutes:$rest ${what.padRight(9)}${'█' * (seconds ~/ 5)}';
    await Future<void>.delayed(Duration(milliseconds: seconds * second));
    now += Duration(seconds: seconds);
  }
  yield 'Done after ${now.inMinutes} min ${now.inSeconds % 60} s';
}

Future<void> main() => clock(training()).forEach(print);
