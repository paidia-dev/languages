-- Inventory.hs and stock.txt stand beside this program.
import Inventory

main :: IO ()
main = do
  items <- parse <$> readFile "stock.txt"
  mapM_ (\i -> putStrLn (name i ++ ": " ++ show (count i))) items
  putStrLn ("All of it is worth " ++ show (sum (map worth items)) ++ ".")
