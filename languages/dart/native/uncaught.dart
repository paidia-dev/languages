Future<void> boom() async {
  await Future.delayed(const Duration(milliseconds: 1));
  throw FormatException('bad', 'abc', 1);
}

void main() {
  boom();
  print('main ends');
  Future.delayed(const Duration(milliseconds: 50), () => print('never'));
}
