import 'dart:io';

void main() {
  // An Expando keeps each value with its object, whatever the two are.
  final numbers = Expando<int>();
  final any = Expando<Object>('any');
  final keys = <Object>[
    Object(),
    [1, 2],
    {'a': 1},
    main,
  ];
  for (final (i, key) in keys.indexed) {
    numbers[key] = i;
    any[key] = [i, '$i', i.isOdd, i / 2][i];
  }
  print([for (final key in keys) (numbers[key], any[key])]);
  numbers[keys.first] = null;
  print([numbers[keys.first], numbers[Object()], any[Object()]]);

  final dir = Directory.systemTemp.createTempSync('dart');
  print([dir.existsSync(), dir.listSync()]);
  dir.deleteSync();
  print(dir.existsSync());

  for (final ask in <Function()>[
    () => stdin.echoMode,
    () => stdin.echoMode = false,
    () => stdin.lineMode = false,
    () => stdin.echoNewlineMode,
    () => stdout.terminalColumns,
  ]) {
    try {
      print(ask());
    } on IOException catch (e) {
      print(e);
    }
  }
  print(Platform.packageConfig);
  exitCode = 300;
}
