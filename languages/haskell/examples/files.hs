-- A gene is a text of four letters, and three of them stand for one
-- building block of a protein. This one is read by your body every day:
-- the longer chain of insulin. Genes.hs and insulin.txt are beside the code.
import Data.List (nub)
import Genes (translate)

main :: IO ()
main = do
  gene <- concat . lines <$> readFile "insulin.txt"
  let protein = translate gene
  putStrLn (unwords (take 6 protein) ++ " …")
  putStrLn (show (length gene) ++ " letters make " ++ show (length protein) ++ " blocks,")
  putStrLn (show (length (nub protein)) ++ " of the 20 kinds that there are.")
