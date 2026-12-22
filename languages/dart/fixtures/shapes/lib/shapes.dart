/// A site's own library, for `checks.dart-libraries`.
library;

import 'package:collection/collection.dart';

part 'src/square.dart';

/// The sum of the areas of [squares].
int total(Iterable<Square> squares) => squares.map((s) => s.area).sum;
