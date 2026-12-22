||| Numbers, characters and their conversions, each computed at run time (`given`) and, where the
||| compiler folds it, at compile time too.
module Main

import Data.Buffer
import Data.Bits
import Data.IORef

%default partial

||| The value, by a way the compiler does not see through.
given : a -> IO a
given x = newIORef x >>= readIORef

each : Show b => List a -> (a -> b) -> IO ()
each xs f = for_ xs $ \x => do
  x <- given x
  putStr "\{show (f x)} "

section : String -> IO () -> IO ()
section title act = do
  putStr "\{title}: "
  act
  putStrLn ""

ints : List Int
ints =
  [ 0, 1, -1, 7, -7, 2147483647, 2147483648, -2147483648, 3000000000, 4294967296
  , 9007199254740991, 9007199254740992, 9007199254740993, -9007199254740993
  , 3037000500, 9223372036854775807, -9223372036854775808 ]

pairs : List (Int, Int)
pairs = [(x, y) | x <- ints, y <- [2, -3, 3000000000, 9007199254740993]]

both : (Int -> Int -> Int) -> (Int, Int) -> Int
both f (x, y) = f x y

doubles : List Double
doubles =
  [ 0.0, 1.0, -1.0, 0.1, 1.5, 100.0, 1.0e10, 1.0e20, 1.0e21, 1.0e22, 123456789012345680000.0
  , 1234567890123456800000.0, 1.5e300, 0.01, 0.001, 0.0001, 0.00012345, 0.00001, 1.5e-5
  , 0.000001, 1.5e-7, 1.0e-10, 3.141592653589793, 12345678.9, 5.0e-324
  , 1.7976931348623157e308, 9007199254740993.0 ]

numerals : List String
numerals =
  [ "", "0", "12", "-12", "+5", " 12 ", "12abc", "0x10", "#xff", "1e3", "12.9", "-12.9", ".5"
  , "5.", "1/2", "7/2", "99999999999999999999", "abc", "Infinity", "NaN", "1_000", "-", "." ]

main : IO ()
main = do
  section "Int" $ each ints id
  section "Int + 1" $ each ints (+ 1)
  section "Int +" $ each pairs (both (+))
  section "Int -" $ each pairs (both (-))
  section "Int *" $ each pairs (both (*))
  section "Int div" $ each pairs (both div)
  section "Int mod" $ each pairs (both mod)
  section "Int negate" $ each ints negate
  section "Int compare" $ each pairs (\(x, y) => (x < y, x == y, compare x y))
  section "Int and" $ each pairs (both (.&.))
  section "Int or" $ each pairs (both (.|.))
  section "Int xor" $ each pairs (both xor)
  section "Int shiftL" $ each ints (\x => (prim__shl_Int x 3, prim__shl_Int x 40))
  section "Int shiftR" $ each ints (\x => (prim__shr_Int x 3, prim__shr_Int x 40))
  section "Int to Integer" $ each ints (cast {to = Integer})
  section "Int to Nat" $ each ints (cast {to = Nat})
  section "Int to Double" $ each ints (cast {to = Double})
  section "Int to Int8" $ each ints (cast {to = Int8})
  section "Int to Int32" $ each ints (cast {to = Int32})
  section "Int to Int64" $ each ints (cast {to = Int64})
  section "Int to Bits8" $ each ints (cast {to = Bits8})
  section "Int to Bits32" $ each ints (cast {to = Bits32})
  section "Int to Bits64" $ each ints (cast {to = Bits64})
  section "Int to Char" $ each (the (List Int) [0, 65, 233, 26085, 128512, 55296, 1114112]) (cast {to = Char})
  section "Integer to Int" $ each (the (List Integer) [2 `power` 31, 2 `power` 53 + 1, 2 `power` 63, 2 `power` 64 + 5, -(2 `power` 63) - 1]) (cast {to = Int})
  section "Integer" $ each (the (List Integer) [2 `power` 200, -7 `div` 2, -7 `mod` 2, 7 `div` -2, 7 `mod` -2]) id
  section "Bits64 to Int" $ each (the (List Bits64) [1, 18446744073709551615]) (cast {to = Int})
  section "Double" $ each doubles id
  section "Double negate" $ each doubles negate
  section "Double to Int" $ each (the (List Double) [2.7, -2.7, 1.0e18, 1.0e19]) (cast {to = Int})
  section "Double to Integer" $ each (the (List Double) [2.7, -2.7, 1.0e30]) (cast {to = Integer})
  section "Double / 0" $ each (the (List Double) [1.0, -1.0, 0.0]) (/ 0.0)
  section "Double floor" $ each (the (List Double) [2.7, -2.7]) (\x => (floor x, ceiling x, sqrt (x * x)))
  section "String to Int" $ each numerals (cast {to = Int})
  section "String to Integer" $ each numerals (cast {to = Integer})
  section "String to Double" $ each numerals (cast {to = Double})
  section "String to Bits8" $ each numerals (cast {to = Bits8})
  section "Char to Int" $ each ['a', 'é', '日', '😀'] (cast {to = Int})
  section "Char" $ each ['a', 'é', '日', '😀', '\n', '\DEL'] id
  section "Char compare" $ each [('a', 'b'), ('ｆ', '😀'), ('😀', 'ｆ')] (\(x, y) => (x < y, compare x y))
  section "Folded" $ do
    printLn (the Int 3000000000 + 1, the Int 3037000500 * 3037000500)
    printLn (the Int 9223372036854775807 + 1, cast {to = Int} (the Integer 18446744073709551621))
    printLn (the Double 1.0e21 + 1.0, the Double 0.00001 * 1.0)
    printLn (the Double 5.0e-324, the Double 1.0e400, the Double 1.0e400 - 1.0e400)
  -- To twelve digits: the last ones are those of each machine's or browser's own functions.
  section "Double functions" $ each (the (List Double) [0.1, 0.5, 1.0, 2.0, 3.7, 10.0]) $ \x =>
    map (\y => cast {to = Integer} (floor (y * 1.0e12 + 0.5)))
      [exp x, log x, sin x, cos x, tan x, atan x, asin (x / 10), acos (x / 10), pow x 3.3, pow x 0.5]
  section "Buffer" $ do
    Just buffer <- newBuffer 32
      | Nothing => putStrLn "no buffer"
    each ints $ \x => x
    for_ ints $ \x => do
      setInt buffer 0 x
      setInt64 buffer 8 (cast x)
      setInt8 buffer 16 (cast x)
      setInt32 buffer 20 (cast x)
      values <- (,,,) <$> getInt buffer 0 <*> getInt64 buffer 8 <*> getInt8 buffer 16 <*> getInt32 buffer 20
      bytes <- for [0 .. 23] (getBits8 buffer)
      printLn (values, bytes)
  where
    power : Integer -> Nat -> Integer
    power b 0 = 1
    power b (S n) = b * power b n
