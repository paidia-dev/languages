-- Is it better to throw a die twice and keep the better throw, or to
-- throw it once and add one? `do` throws dice, and `Dist` makes a monad
-- of them: it follows every way that they can fall.
import Data.Map (fromListWith, toList)
import Text.Printf (printf)

newtype Dist a = Dist [(a, Rational)]

instance Functor Dist where
  fmap f (Dist xs) = Dist [(f x, p) | (x, p) <- xs]

instance Applicative Dist where
  pure x = Dist [(x, 1)]
  Dist fs <*> Dist xs = Dist [(f x, p * q) | (f, p) <- fs, (x, q) <- xs]

instance Monad Dist where
  Dist xs >>= f = Dist [(y, p * q) | (x, p) <- xs, let Dist ys = f x, (y, q) <- ys]

die :: Dist Int
die = Dist [(n, 1 / 6) | n <- [1 .. 6]]

twice, plusOne :: Dist Int
twice = do
  a <- die
  b <- die
  pure (max a b)
plusOne = (+ 1) <$> die

chart :: String -> Dist Int -> IO ()
chart title (Dist xs) = do
  printf "%s: %.2f on average\n" title (fromRational average :: Double)
  mapM_ row (toList (fromListWith (+) xs))
  where
    average = sum [fromIntegral x * p | (x, p) <- xs]
    row (x, p) = putStrLn (show x ++ " " ++ replicate (round (72 * p)) '■')

main :: IO ()
main = do
  chart "The better of two" twice
  chart "One, and one more" plusOne
