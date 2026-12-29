-- The Vigenère cipher: each letter of the text moves on by a letter of
-- the key, which starts again as often as it has to. The first argument
-- is the key, and the input the text.
import Data.Char (chr, isLower, ord)
import System.Environment (getArgs)

-- | The key never ends: `cycle` repeats it for as long as there is text.
encrypt, decrypt :: String -> String -> String
encrypt key = shift (map place (cycle key))
decrypt key = shift (map (negate . place) (cycle key))

shift :: [Int] -> String -> String
shift (n : ns) (c : cs)
  | isLower c = chr (ord 'a' + (place c + n) `mod` 26) : shift ns cs
  | otherwise = c : shift (n : ns) cs
shift _ _ = []

place :: Char -> Int
place c = ord c - ord 'a'

main :: IO ()
main = do
  arguments <- getArgs
  let key = case arguments of
        first : _ -> first
        [] -> "lemon"
  text <- getContents
  putStrLn (encrypt key text)
  putStrLn (decrypt key (encrypt key text))
