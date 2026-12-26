import 'dart:async';

Future<int> f(int n) async {
  print('f$n start');
  await null;
  print('f$n end');
  return n;
}

Stream<int> s() async* {
  try {
    yield 1;
    yield 2;
    yield 3;
  } finally {
    print('s done');
  }
}

void main() async {
  print('main');
  Timer.run(() => print('timer before the microtasks'));
  scheduleMicrotask(() => print('micro 1'));
  Timer.run(() => print('timer 0'));
  Future(() => print('future'));
  Future.microtask(() => print('micro 2'));
  Future.value(1).then((_) => print('value'));
  Future.sync(() => print('sync'));
  // Long after the rest, also on a busy machine.
  Timer(const Duration(milliseconds: 1500), () => print('timer 1500'));
  Timer(const Duration(milliseconds: 1000), () => print('timer 1000'));
  print(await f(1));
  print(await Future.wait([f(2), f(3)]));
  await for (final x in s()) {
    print(x);
    if (x == 2) break;
  }
  final c = StreamController<int>(
    onListen: () => print('listen'),
    onCancel: () => print('cancel'),
  );
  c
    ..add(1)
    ..add(2)
    ..addError('oops')
    ..close();
  await c.stream.handleError((e) => print('error $e')).forEach(print);
  final b = StreamController<int>.broadcast()
    ..stream.listen((x) => print('a$x'));
  b.stream.listen((x) => print('b$x'));
  b.add(1);
  await b.close();
  print(
    await Stream.fromIterable([1, 2, 3])
        .map((x) => x * 2)
        .where((x) => x > 2)
        .toList(),
  );
  print(
    await Stream.periodic(
      const Duration(milliseconds: 2),
      (i) => i,
    ).take(3).toList(),
  );
  try {
    await Future.error('bad');
  } catch (e) {
    print('caught $e');
  }
  try {
    await Future.delayed(const Duration(seconds: 1))
        .timeout(const Duration(milliseconds: 5));
  } catch (e) {
    print('${e.runtimeType} $e');
  }
  try {
    await Future.wait([Future.error('w1'), Future.error('w2')]);
  } catch (e) {
    print(e);
  }
  final done = Completer<String>();
  Timer(const Duration(milliseconds: 1), () => done.complete('done'));
  print(await done.future);
  try {
    done.complete('x');
  } catch (e) {
    print(e);
  }
  runZonedGuarded(
    () {
      print('in zone');
      Timer.run(() => throw 'zoned');
    },
    (e, s) => print('zone caught $e'),
    zoneSpecification: ZoneSpecification(
      print: (self, parent, zone, line) => parent.print(zone, '[$line]'),
    ),
  );
  await Future.delayed(const Duration(milliseconds: 30));
  final ticked = Completer<Timer>();
  var ticks = 0;
  Timer.periodic(const Duration(milliseconds: 3), (t) {
    print('tick ${++ticks}');
    if (ticks < 3) return;
    t.cancel();
    ticked.complete(t);
  });
  print((await ticked.future).isActive);
  final it = StreamIterator(Stream.fromIterable(['x', 'y']));
  while (await it.moveNext()) {
    print(it.current);
  }
  print([
    await Future.any([
      Future.delayed(const Duration(milliseconds: 9), () => 'slow'),
      Future.value('fast'),
    ]),
    await (Future.value(1), Future.value('a')).wait,
  ]);
  unawaited(
    Future.delayed(const Duration(milliseconds: 1), () => print('last')),
  );
  print('end of main');
}
