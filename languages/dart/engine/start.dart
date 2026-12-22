// SPDX-License-Identifier: MIT OR Apache-2.0
//
// The entry point of a program that uses files: they are in memory, by the Dart team's
// `package:file`, and gone after the run. ../sources.ts puts it before the program.
import 'dart:io';

import 'package:file/memory.dart';

import 'main.dart' as program;

final class _Files extends IOOverrides {
  final _files = MemoryFileSystem();

  @override
  Directory createDirectory(String path) => _files.directory(path);
  @override
  File createFile(String path) => _files.file(path);
  @override
  Link createLink(String path) => _files.link(path);
  @override
  Directory getCurrentDirectory() => _files.currentDirectory;
  @override
  void setCurrentDirectory(String path) => _files.currentDirectory = path;
  @override
  Directory getSystemTempDirectory() => _files.systemTempDirectory;
  @override
  Future<FileStat> stat(String path) => _files.stat(path);
  @override
  FileStat statSync(String path) => _files.statSync(path);
  @override
  Future<bool> fseIdentical(String a, String b) => _files.identical(a, b);
  @override
  bool fseIdenticalSync(String a, String b) => _files.identicalSync(a, b);
  @override
  Future<FileSystemEntityType> fseGetType(String path, bool followLinks) =>
      _files.type(path, followLinks: followLinks);
  @override
  FileSystemEntityType fseGetTypeSync(String path, bool followLinks) =>
      _files.typeSync(path, followLinks: followLinks);
  @override
  bool fsWatchIsSupported() => false;
}

void main(List<String> arguments) {
  IOOverrides.global = _Files();
  final Function main = program.main;
  main is Function(List<String>) ? main(arguments) : main();
}
