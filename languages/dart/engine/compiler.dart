// SPDX-License-Identifier: MIT OR Apache-2.0
//
// The compiler in the page: the Dart team's dart2wasm, itself compiled by dart2wasm. It compiles
// a program held in memory to WebAssembly and gives back the module, the JavaScript that starts
// it, its source map and the front end's messages. ../compiler.ts loads it.

// ignore_for_file: implementation_imports

import 'dart:convert';
import 'dart:js_interop';
import 'dart:math';
import 'dart:typed_data';

import 'package:_fe_analyzer_shared/src/messages/codes.dart'
    show FormattedMessage;
import 'package:_fe_analyzer_shared/src/util/colors.dart' as colors;
import 'package:dart2wasm/compile.dart';
import 'package:dart2wasm/compiler_options.dart';
import 'package:dart2wasm/io_util.dart';
import 'package:front_end/src/api_prototype/file_system.dart';
import 'package:front_end/src/api_unstable/vm.dart' show CfeDiagnosticMessage;

/// Files in memory, by the path of their `file:` URI.
class MemoryFiles implements FileSystem {
  final Map<String, Uint8List> bytes = {};

  @override
  FileSystemEntity entityForUri(Uri uri) => MemoryFile(this, uri);
}

class MemoryFile implements FileSystemEntity {
  final MemoryFiles files;
  @override
  final Uri uri;

  MemoryFile(this.files, this.uri);

  Uint8List? get _bytes => uri.isScheme('file') ? files.bytes[uri.path] : null;

  @override
  Future<bool> exists() async => _bytes != null || uri.path.endsWith('/');

  @override
  Future<bool> existsAsyncIfPossible() => exists();

  @override
  Future<Uint8List> readAsBytes() async =>
      _bytes ?? (throw FileSystemException(uri, 'No such file'));

  @override
  Future<Uint8List> readAsBytesAsyncIfPossible() => readAsBytes();

  @override
  Future<String> readAsString() async => utf8.decode(await readAsBytes());
}

/// Keeps what the compiler writes.
class Written extends CompilerPhaseInputOutputManager {
  Uint8List? wasm;
  String? js;
  String? map;

  Written(super.fileSystem, super.options);

  @override
  Future<void> writeWasmModule(Uint8List module, String name) async =>
      wasm = module;

  @override
  Future<void> writeWasmSourceMap(String text, String name) async => map = text;

  @override
  Future<void> writeJsRuntime(String text) async => js = text;

  @override
  Future<void> writeSupportJs(String text) async {}
}

/// A message of the front end, with its place in the file.
Map<String, Object?> told(CfeDiagnosticMessage message) =>
    message is FormattedMessage
    ? {
        'severity': message.severity.name,
        'code': message.codeName,
        'message': [
          message.problemMessage,
          ?message.correctionMessage,
        ].join('\n'),
        if (message.uri case final uri?) 'uri': '$uri',
        'offset': message.charOffset,
        'length': message.length,
        'related': [...?message.relatedInformation?.map(told)],
      }
    : {
        'severity': message.severity.name,
        'message': message.plainTextFormatted.join('\n'),
      };

extension type Output._(JSObject _) implements JSObject {
  external factory Output({
    JSUint8Array? wasm,
    String? js,
    String? map,
    String messages,
    String? failure,
  });
}

/// Where the libraries are: a name that no program knows, for one that imported them would have the
/// compiler read them as a text, which ends it.
final _platform = '/${Random().nextInt(1 << 32)}';

Future<Output> compileProgram(
  Uint8List platform,
  Map<String, Object?> program,
) async {
  final files = MemoryFiles()..bytes[_platform] = platform;
  for (final MapEntry(key: path, value: text)
      in (program['files'] as Map<String, Object?>).entries) {
    files.bytes[path] = utf8.encode(text as String);
  }
  final options =
      WasmCompilerOptions(
          mainUri: Uri.file(program['main'] as String),
          outputFile: 'program.wasm',
        )
        ..platformPath = Uri.file(_platform)
        ..environment = const {};
  if (program['packages'] case final String path) {
    options.packagesPath = Uri.file(path);
  }
  final written = Written(files, options);
  final messages = <Map<String, Object?>>[];
  String? failure;
  try {
    final result = await compile(
      options,
      written,
      (message) => messages.add(told(message)),
    );
    if (result is CFECrashError) {
      failure = '${result.error}\n${result.stackTrace}';
    }
  } catch (error, stack) {
    failure = '$error\n$stack';
  }
  return Output(
    wasm: written.wasm?.toJS,
    js: written.js,
    map: written.map,
    messages: jsonEncode(messages),
    failure: failure,
  );
}

/// Takes the platform file and answers what compiles a program: `(json) => Promise<Output>`.
@JS()
external set dartCompiler(JSFunction start);

void main() {
  colors.enableColors = false;
  dartCompiler = ((JSUint8Array platform) {
    // In the module's own memory, where the compiler reads it faster.
    final bytes = Uint8List.fromList(platform.toDart);
    return ((String program) => compileProgram(
      bytes,
      jsonDecode(program) as Map<String, Object?>,
    ).toJS).toJS;
  }).toJS;
}
