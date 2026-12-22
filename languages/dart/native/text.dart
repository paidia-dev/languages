import 'dart:convert';

enum Color {
  red,
  green;

  int get twice => index * 2;
}

enum Planet {
  earth(5.9),
  mars(0.6);

  final double mass;
  const Planet(this.mass);
  @override
  String toString() => 'Planet $name';
}

class Plain {
  final int x;
  Plain(this.x);
  void m() {}
  static void s() {}
}

class Box<T> {
  final T value;
  const Box(this.value);
}

typedef F = int Function(String, {required bool a});

extension type Id(int value) {
  Id next() => Id(value + 1);
}

mixin M on Plain {
  int twice() => x * 2;
}

class Mixed extends Plain with M {
  Mixed(super.x);
}

int top(String s, {required bool a}) => 1;

void main() {
  print([
    Color.red,
    Color.values,
    Color.green.twice,
    Color.values.byName('red'),
    Planet.mars,
    Planet.earth.mass,
  ]);
  print([
    Plain(1),
    Box(3),
    Box<List<int>>([1]).runtimeType,
    (1, 'a', b: 2.5),
    (1, 2) == (1, 2),
    (a: 1, b: 2) == (b: 2, a: 1),
    Id(3).next(),
    Mixed(4).twice(),
    Mixed(4) is M,
  ]);
  print([
    int,
    String,
    List<int>,
    F,
    Null,
    dynamic,
    Object,
    Never,
    <int>[].runtimeType,
    'x'.runtimeType,
    1.5.runtimeType,
    true.runtimeType,
    null.runtimeType,
    (1, x: 2).runtimeType,
    Color.red.runtimeType,
  ]);
  print([#foo, #foo.bar, Symbol('+'), const Symbol('x') == #x]);
  print([
    top is F,
    top.runtimeType,
    (() => 1).runtimeType,
    ((int x, [String? y]) async => x).runtimeType,
  ]);
  print([
    'Straße'.toLowerCase(),
    'ÇAĞ'.toLowerCase(),
    'i'.toUpperCase(),
    'ß'.length,
    '👍🏽'.length,
    '👍🏽'.runes.length,
    'abc'.codeUnits,
    String.fromCharCodes([0x1f600, 65]),
    'a\u0301'.length,
  ]);
  print([
    'a,b,,c'.split(','),
    'abc'.split(''),
    ''.split(','),
    ' x '.trim(),
    '\u00a0x\ufeff'.trim(),
    'x'.padLeft(3, '*'),
    'abcabc'.replaceAll('b', '-'),
    'abc'.replaceRange(1, 2, 'XX'),
    'aXbX'.replaceFirst('X', 'y', 2),
    'abc'.compareTo('abd'),
    'ab' * 3,
    'abc'.contains('bc', 2),
    'banana'.lastIndexOf('an'),
  ]);
  print([
    RegExp(r'(\d+)-(\w+)').firstMatch('a 12-xy')!.groups([0, 1, 2]),
    RegExp(r'(?<y>\d{4})').firstMatch('in 2026')!.namedGroup('y'),
    RegExp(r'(?<=\$)\d+').stringMatch(r'$42'),
    RegExp('^b', multiLine: true).allMatches('a\nb\nb').length,
    RegExp('A', caseSensitive: false).hasMatch('a'),
    RegExp('.', dotAll: true).hasMatch('\n'),
    RegExp(r'\p{L}+', unicode: true).stringMatch('1éa'),
    'a1b2'.replaceAllMapped(RegExp(r'\d'), (m) => '<${m[0]}>'),
    'a1b2'.splitMapJoin(
      RegExp(r'\d'),
      onMatch: (m) => '-',
      onNonMatch: (s) => s.toUpperCase(),
    ),
    RegExp.escape('a.b*c'),
  ]);
  print(
    jsonEncode({
      'a': [1, 2.0, 1.5, null, true, 'é"\n\u0001'],
      'b': {},
    }),
  );
  print(
    const JsonEncoder.withIndent('  ').convert({
      'a': [
        1,
        {'b': 2},
      ],
      'c': [],
    }),
  );
  print(
    jsonDecode('{"a": [1, 2.0, 1e3, 12345678901234567890], "b": "\\u00e9"}'),
  );
  print([
    jsonDecode('[1]').runtimeType,
    jsonDecode('1').runtimeType,
    jsonDecode('1.0').runtimeType,
  ]);
  print([
    utf8.encode('é👍'),
    utf8.decode([195, 169]),
    latin1.encode('é'),
    base64.encode([1, 2, 3, 4]),
    base64Url.decode('AQID-_8='),
    ascii.decode([72, 105]),
    const LineSplitter().convert('a\r\nb\nc'),
    Uri.encodeComponent('a b&é'),
    htmlEscape.convert('<a href="x">'),
  ]);
  print([
    Uri.parse('https://u@h.org:81/a/../b?q=1&q=2#f').queryParametersAll,
    Uri.parse('http://h/a/b').resolve('../c'),
    Uri(scheme: 'x', host: 'h', path: 'p q'),
    Uri.tryParse(':::'),
  ]);
  print([
    DateTime.utc(2026, 2, 30),
    DateTime.parse('2026-12-22T10:00:00Z').add(const Duration(days: 10)),
    DateTime.utc(2026, 12, 22).weekday,
    DateTime.utc(2026).difference(DateTime.utc(2025)).inDays,
    DateTime.fromMillisecondsSinceEpoch(0, isUtc: true).toIso8601String(),
    const Duration(hours: 25, milliseconds: 5),
    -const Duration(seconds: 1),
    DateTime.tryParse('x'),
    DateTime.utc(-1),
    DateTime.utc(2026, 1, 1, 0, 0, 0, 1, 2),
  ]);
  final b = StringBuffer('a')
    ..write(1)
    ..writeAll([1, 2], '-')
    ..writeln()
    ..writeCharCode(66);
  print([b.length, '$b']);
  print('''a
  b\tc''');
  print(r'raw\n$x');
  for (final f in <Object? Function()>[
    () => jsonDecode('{"a": }'),
    () => jsonDecode(''),
    () => jsonEncode(Object()),
    () => utf8.decode([255]),
    () => 'abc'[3],
    () => Uri.parse('http://[x'),
    () => base64.decode('a'),
    () => ascii.encode('é'),
    () => Color.values.byName('blue'),
    () => DateTime.parse('x'),
    () => ascii.decode([200]),
  ]) {
    try {
      print(f());
    } catch (e) {
      print('${e.runtimeType}: $e');
    }
  }
}
