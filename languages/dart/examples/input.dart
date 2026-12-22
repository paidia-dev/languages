import 'dart:io';

/// Sums the numbers of the input, a line at a time. The first argument names the sum.
void main(List<String> arguments) {
  final name = arguments.isEmpty ? 'sum' : arguments.first;
  num sum = 0;
  for (String? line; (line = stdin.readLineSync()) != null;) {
    final number = num.tryParse(line!);
    if (number == null) {
      stderr.writeln('Not a number: $line');
    } else {
      sum += number;
    }
  }
  print('$name = $sum');
}
