part of '../shapes.dart';

/// A square by its side.
class Square {
  final int side;
  Square(this.side) {
    if (side < 0) throw ArgumentError.value(side, 'side', 'is negative');
  }

  int get area => side * side;
}
