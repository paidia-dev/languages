import 'dart:async';

Future<void> bake(String what) async {
  print('start $what');
  await null;
  print('end $what');
}

Future<int> number(int n) async {
  if (n.isOdd) await null;
  if (n > 1) throw 'no $n';
  return n;
}

Future<int> through(int n) async => number(n);

Future<void> login() async {
  print('hello');
  await Future.microtask(() => print('checked'));
  print('welcome');
}

void main() {
  // Who waits for a future goes on before the microtasks that wait.
  bake('bread').then((_) => print('bread served'));
  bake('cake').then((_) => print('cake served'));
  for (var n = 0; n < 4; n++) {
    number(n).then((n) => print('got $n'), onError: print);
    through(n).then((n) => print('through $n'), onError: print);
  }
  login().whenComplete(() => print('logged in'));
  scheduleMicrotask(() => print('microtask'));
  print('main goes on');
}
