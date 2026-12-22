import 'dart:math';
import 'dart:typed_data';

void main() {
  print([
    1 << 62,
    1 << 63,
    1 << 64,
    -1 >>> 1,
    -1 >> 1,
    5 ~/ -2,
    5 % -3,
    -5 % 3,
    (-5).remainder(3),
  ]);
  print([
    9223372036854775807 + 1,
    0x7fffffffffffffff * 2,
    -9223372036854775808 ~/ -1,
  ]);
  print([
    1.0,
    1e21,
    1e20,
    123456789012345680000.0,
    1e-7,
    0.000001,
    1 / 3,
    -0.0,
    double.nan,
    double.infinity,
    5e-324,
    double.maxFinite,
  ]);
  print([
    1.5.round(),
    2.5.round(),
    -2.5.round(),
    2.5.roundToDouble(),
    1.9.toInt(),
    -1.9.truncate(),
    1.1.ceil(),
    7.0 ~/ 2,
    7.5 % 2,
  ]);
  print([
    1 == 1.0,
    1.hashCode == 1.0.hashCode,
    identical(1, 1.0),
    1 is double,
    1.0 is int,
    3.compareTo(3.5),
    double.nan == double.nan,
  ]);
  print([
    1.toStringAsFixed(2),
    1.005.toStringAsFixed(2),
    123.456.toStringAsPrecision(4),
    123456.789.toStringAsExponential(3),
    1e100.toStringAsFixed(1),
  ]);
  print([
    255.toRadixString(16),
    (-255).toRadixString(2),
    35.toRadixString(36),
    int.parse('-ff', radix: 16),
    int.tryParse('0x1F'),
    int.tryParse('1.0'),
    int.tryParse(' 42 '),
    int.tryParse('9223372036854775808'),
  ]);
  print([
    double.parse('1e3'),
    double.tryParse('.5'),
    double.tryParse('5.'),
    double.tryParse('nan'),
    double.tryParse('NaN'),
    num.parse('10'),
    num.parse('10.0'),
    num.tryParse(''),
  ]);
  print([
    10.gcd(4),
    7.modPow(100, 13),
    3.modInverse(11),
    5.bitLength,
    (-1).bitLength,
    5.isEven,
    6.sign,
    (-2.5).sign,
    5.clamp(1, 3),
    10.toUnsigned(3),
    200.toSigned(8),
  ]);
  print([
    sqrt(2),
    pow(2, 10),
    pow(2, 0.5),
    pow(2, -1),
    pow(2, 64),
    sin(1),
    atan2(1, 2),
    log(10),
    exp(1),
    max(1, 2.0),
    min(-0.0, 0.0),
    pi,
    e,
  ]);
  final random = Random(42);
  print([
    for (var i = 0; i < 5; i++) random.nextInt(1000),
    random.nextDouble(),
    random.nextBool(),
  ]);
  print(([1, 2, 3, 4, 5, 6, 7, 8]..shuffle(Random(7))));
  print(
    BigInt.parse('123456789012345678901234567890') * BigInt.from(987654321),
  );
  print([
    BigInt.two.pow(200),
    BigInt.from(-7) ~/ BigInt.from(2),
    BigInt.from(-7) % BigInt.from(2),
    BigInt.from(7).modPow(BigInt.from(560), BigInt.from(561)),
    BigInt.parse('ff', radix: 16).toRadixString(2),
  ]);
  final bytes = ByteData(16)
    ..setInt32(0, -1)
    ..setFloat64(8, 3.14)
    ..setUint16(4, 0xabcd, Endian.little);
  print([
    bytes.getUint32(0),
    bytes.getFloat64(8),
    bytes.getUint8(4),
    bytes.getInt64(8),
  ]);
  print([
    Uint8List.fromList([256, -1, 300]),
    Int8List.fromList([200]),
    Uint8ClampedList.fromList([300, -5]),
    Float32List.fromList([0.1]),
    Int64List(2),
    Float32x4(1, 2, 3, 4) + Float32x4.splat(1),
  ]);
  print([
    0.1 + 0.2,
    100.0,
    1e3,
    12345678.9,
    4.35,
    2.0e-10,
    1.7976931348623157e308 * 10,
  ]);
  for (final f in [
    () => 1 ~/ 0,
    () => 1 % 0,
    () => double.nan.toInt(),
    () => double.infinity.round(),
    () => int.parse('x'),
    () => double.parse('x'),
    () => 1 << -1,
    () => 5.toRadixString(1),
    () => Random(1).nextInt(0),
    () => 1.toStringAsFixed(30),
    () => BigInt.one ~/ BigInt.zero,
    () => 3.modInverse(9),
    () => BigInt.parse('z'),
  ]) {
    try {
      print(f());
    } catch (e) {
      print('${e.runtimeType}: $e');
    }
  }
}
