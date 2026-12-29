/// The first three of a race. A list counts from 0, so its third has the number 2.
const runners = ['Amara', 'Bilal', 'Chiyo'];

String medal(int place) {
  final runner = runners[place];
  return '$place. $runner';
}

void main() {
  for (var place = 1; place <= 3; place++) {
    print(medal(place));
  }
}
