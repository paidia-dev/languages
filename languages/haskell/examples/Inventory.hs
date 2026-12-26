module Inventory (Item (..), parse, worth) where

data Item = Item {name :: String, count :: Int, price :: Double}

-- | An item for each line, such as "pens 12 1.50".
parse :: String -> [Item]
parse text = [Item n (read c) (read p) | [n, c, p] <- map words (lines text)]

worth :: Item -> Double
worth item = fromIntegral (count item) * price item
