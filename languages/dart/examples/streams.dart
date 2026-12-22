import 'dart:async';

/// The Collatz sequence from `n`, a number at a time.
Stream<int> collatz(int n) async* {
  yield n;
  while (n != 1) {
    await Future<void>.delayed(const Duration(milliseconds: 5));
    n = n.isEven ? n ~/ 2 : 3 * n + 1;
    yield n;
  }
}

Future<String> steps(int n) async {
  final length = await collatz(n).length;
  return '$n takes ${length - 1} steps';
}

Future<void> main() async {
  await for (final n in collatz(6)) {
    print(n);
  }

  // These run at the same time, and the results keep their order.
  final results = await Future.wait([steps(27), steps(1), steps(97)]);
  results.forEach(print);

  try {
    await steps(3).timeout(const Duration(milliseconds: 1));
  } on TimeoutException {
    print('3 took too long');
  }
}
