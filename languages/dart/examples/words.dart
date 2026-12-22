/// How often each word is in a text, the most frequent first.
Map<String, int> count(String text) {
  final counts = <String, int>{};
  for (final match in RegExp(r"[a-z']+").allMatches(text.toLowerCase())) {
    counts.update(match[0]!, (n) => n + 1, ifAbsent: () => 1);
  }
  return counts;
}

void main() {
  const text = '''
    She sells sea shells by the sea shore.
    The shells she sells are sea shells, I'm sure.
  ''';

  final words = count(text).entries.toList()
    ..sort((a, b) => b.value.compareTo(a.value));

  for (final MapEntry(key: word, value: n) in words.take(4)) {
    print('${word.padRight(8)}${'#' * n} $n');
  }
}
