{-# LANGUAGE LinearTypes #-}

-- | A tiny local package for the Haskell package's checks.
module Linear.Demo (swapL, Pair (..), twice) where

-- | A pair that must be used linearly.
data Pair a b where
  Pair :: a %1 -> b %1 -> Pair a b

-- | Swap a pair, using each part once.
swapL :: Pair a b %1 -> Pair b a
swapL (Pair a b) = Pair b a

-- | An ordinary function of the package.
twice :: (a -> a) -> a -> a
twice f = f . f
