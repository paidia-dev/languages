import 'dart:convert';
import 'dart:io';

void main(List<String> args) async {
  print(args);
  stdout.write('Name? ');
  final name = stdin.readLineSync();
  print('Hello, $name');
  print(stdin.readLineSync(encoding: utf8, retainNewlines: true));
  print(stdin.readByteSync());
  print(
    await stdin
        .transform(utf8.decoder)
        .transform(const LineSplitter())
        .toList(),
  );
  stdout
    ..writeln('a')
    ..writeAll([1, 2], ',')
    ..writeCharCode(10)
    ..add([0xc3])
    ..add([0xa9, 10]);
  stderr.writeln('to stderr');
  await stdout.flush();
  final f = File('notes.txt')..writeAsStringSync('one\ntwo\n');
  f.writeAsStringSync('three\n', mode: FileMode.append);
  print([
    f.readAsLinesSync(),
    f.lengthSync(),
    f.existsSync(),
    f.path,
    await f.readAsString(),
  ]);
  final d = Directory('sub/deep')..createSync(recursive: true);
  await File('${d.path}/x.txt').writeAsBytes([1, 2]);
  print([for (final e in Directory('sub').listSync(recursive: true)) e.path]);
  final sink = File('log.txt').openWrite()
    ..writeln('l1')
    ..write('l2');
  await sink.close();
  await File('log.txt')
      .openRead()
      .transform(utf8.decoder)
      .transform(const LineSplitter())
      .forEach(print);
  f.renameSync('b.txt');
  print([
    f.existsSync(),
    File('b.txt').existsSync(),
    FileSystemEntity.typeSync('sub'),
    FileSystemEntity.isFileSync('b.txt'),
  ]);
  try {
    File('nope').readAsStringSync();
  } catch (e) {
    print(e.runtimeType);
  }
  File('b.txt').deleteSync();
  Directory('sub').deleteSync(recursive: true);
  File('log.txt').deleteSync();
  print([
    Platform.isLinux,
    Platform.pathSeparator,
    Platform.lineTerminator.length,
    Platform.script.path.endsWith('.dart'),
    stdout.hasTerminal,
    stdin.hasTerminal,
  ]);
  sleep(const Duration(milliseconds: 20));
  exitCode = 3;
  Future.delayed(const Duration(milliseconds: 5), () {
    print('later');
  });
}
