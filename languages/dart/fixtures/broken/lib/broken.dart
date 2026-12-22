/// A library that needs a computer, for `checks.dart-libraries`.
library;

import 'dart:ffi';

int get size => sizeOf<Int32>();
