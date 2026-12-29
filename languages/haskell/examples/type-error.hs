-- GHC rejects this: `length` gives an Int, and `/` divides fractions. It is
-- `sum marks / fromIntegral (length marks)`.
average :: [Double] -> Double
average marks = sum marks / length marks

main :: IO ()
main = print (average [7.5, 9, 6])
