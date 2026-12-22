import 'dart:collection';

class P implements Comparable<P> {
  final int a;
  const P(this.a);
  @override
  bool operator ==(Object o) => o is P && o.a == a;
  @override
  int get hashCode => a;
  @override
  int compareTo(P o) => a - o.a;
  @override
  String toString() => 'P$a';
}

class Q {
  @override
  dynamic noSuchMethod(Invocation i) =>
      '${i.memberName} ${i.positionalArguments} ${i.namedArguments} ${i.isMethod}';
}

abstract class A {
  void f();
}

class L {
  late final int v;
  late int w = 3;
  final String? s;
  L(this.s);
}

int fib(int n) => n < 2 ? n : fib(n - 1) + fib(n - 2);
Iterable<int> gen(int n) sync* {
  for (var i = 0; i < n; i++) {
    if (i == 3) yield* [10, 20];
    yield i;
  }
}

void main() {
  final l = [3, 1, 2];
  print([
    l..sort(),
    l.reversed,
    l.map((x) => x * 2),
    l.where((x) => x > 1).toList(),
    l.fold(0, (a, b) => a + b),
    l.expand((x) => [x, x]),
    l.sublist(1),
    l.indexOf(2),
    l.asMap(),
    l.take(2),
    l.skip(1),
    l.first,
    l.contains(4),
    l.join('-'),
    [...l, if (l.length > 2) 9, for (final x in l) x * x],
    [1, ?null, 2],
  ]);
  print([
    {1, 2, 2},
    {1: 'a'}..addAll({2: 'b'}),
    {1, 2}.union({3}),
    {1, 2}.difference({2}),
    {'b': 1, 'a': 2}.entries,
    SplayTreeMap.of({'b': 1, 'a': 2}),
    LinkedHashMap.of({3: 1, 1: 2}),
    Queue.of([1, 2])..addFirst(0),
    SplayTreeSet.of([3, 1]),
    {P(1): 1}[P(1)],
    HashSet.of([1]).contains(1),
    UnmodifiableListView([1]),
  ]);
  print([
    gen(5),
    gen(2).toList(),
    List.generate(3, (i) => i),
    List.filled(2, 0),
    List.unmodifiable([1]),
    List.empty(),
    Iterable.generate(3),
    [
      [1],
      [2],
    ].expand((x) => x),
    l.indexed,
    [P(2), P(1)]..sort(),
    l.followedBy([7]),
    {1: 2}.map((k, v) => MapEntry(v, k)),
  ]);
  print(List.generate(200, (i) => i));
  print(Iterable.generate(200));
  print([Q() as dynamic]..clear());
  final dynamic q = Q();
  print([q.foo(1, x: 2), q.bar, fib(20)]);
  final self = [];
  self.add(self);
  print(self);
  final m = {};
  m['m'] = m;
  print(m);
  final sorted = List.generate(50, (i) => (i * 7) % 10)..sort();
  print(sorted);
  final pairs = List.generate(40, (i) => (i * 7 % 5, i))
    ..sort((a, b) => a.$1 - b.$1);
  print(pairs);
  final (a, [b, ...rest]) = (1, [2, 3, 4]);
  print([a, b, rest]);
  print(switch ({
    'k': [1, 2],
  }) {
    {'k': [final int x, _]} when x > 0 => x,
    _ => 0,
  });
  final fixed = List.filled(1, 0), con = const [1];
  List<int>? none;
  dynamic d = 5;
  Object o = 'str';
  void deep(int n) {
    if (n == 0) throw 'done';
    deep(n - 1);
  }

  for (final f in <Object? Function()>[
    () => l[3],
    () => l[-1],
    () => <int>[][0],
    () => fixed.add(1),
    () => con.add(1),
    () => (con as dynamic)[0] = 2,
    () => none!,
    () => none!.length,
    () => (o as int),
    () => [].first,
    () => [1, 2].single,
    () => [].reduce((a, b) => a),
    () => [1].firstWhere((x) => x > 1),
    () => {1: 2}.remove(3),
    () => l.sublist(5),
    () => l.elementAt(9),
    () => l.take(-1),
    () => l.insert(9, 1),
    () => l.removeAt(9),
    () => [1, 'a'].cast<int>().toList(),
    () => (l as List<dynamic>).add('x'),
    () => (<String, int>{} as dynamic)[1] = 2,
    () => L(null).v,
    () {
      final x = L(null);
      x.v = 1;
      x.v = 2;
      return 0;
    },
    () => L(null).w,
    () => throw 'text',
    () => throw P(3),
    () => throw ArgumentError('bad'),
    () => throw ArgumentError.value(3, 'n', 'too big'),
    () => throw ArgumentError.notNull('x'),
    () => throw RangeError('r'),
    () => throw RangeError.range(5, 1, 3, 'i'),
    () => throw RangeError.value(5),
    () => throw StateError('s'),
    () => throw UnimplementedError(),
    () => throw UnsupportedError('u'),
    () => throw Exception('e'),
    () => throw Exception(),
    () => throw FormatException('f', 'source', 2),
    () => throw AssertionError('a'),
    () => throw Error(),
    () {
      assert(false, 'on');
      return 'asserts off';
    },
    () => deep(100),
    () => throw IndexError.withLength(5, 3),
    () => Zone0(),
    () => (1 as dynamic) + 'a',
    () => ('a' as dynamic) + 1,
    () => (true as dynamic) as String,
    () => (o as List<int>).length,
  ]) {
    try {
      print(f());
    } catch (e) {
      print('${e.runtimeType}: $e');
    }
  }
}

class Zone0 {}
