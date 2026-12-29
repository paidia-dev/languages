import 'dart:math';

/// What a chat can hold. The class is sealed, so its kinds are all in this file.
sealed class Message {
  const Message(this.from);
  final String from;
}

class Text extends Message {
  const Text(super.from, this.text);
  final String text;
}

class Photo extends Message {
  const Photo(super.from, {required this.of, this.likes = 0});
  final String of;
  final int likes;
}

class Voice extends Message {
  const Voice(super.from, this.length);
  final Duration length;
}

/// The analyzer checks that every kind has its case: take one away and see.
String words(Message message) => switch (message) {
  Text(:final text) => text,
  Photo(:final of, likes: 0) => '[photo: $of]',
  Photo(:final of, :final likes) => '[photo: $of] ♥ $likes',
  Voice(:final length) => '${'▂▅▃▇▄' * max(1, length.inSeconds ~/ 5)} ${length.inSeconds} s',
};

/// Mine stand on the right, the others' on the left.
void draw(Message message, {String me = 'Ada', int width = 34}) {
  final text = words(message);
  final line = '─' * (text.length + 2);
  for (final row in ['╭$line╮', '│ $text │', '╰$line╯']) {
    print(message.from == me ? row.padLeft(width) : row);
  }
}

void main() => const [
  Text('Ben', 'Where are you?'),
  Photo('Ada', of: 'a beach', likes: 3),
  Voice('Ben', Duration(seconds: 12)),
  Text('Ada', 'Bring the towels!'),
].forEach(draw);
