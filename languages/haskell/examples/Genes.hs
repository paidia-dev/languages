module Genes (translate) where

-- | The blocks that a gene stands for, up to the first stop.
translate :: String -> [String]
translate (a : b : c : rest)
  | block [a, b, c] /= "stop" = block [a, b, c] : translate rest
translate _ = []

-- | The genetic code. The blocks stand in the order of the letters TCAG.
block :: String -> String
block codon = blocks !! foldl (\n letter -> 4 * n + place letter) 0 codon
  where
    place letter = length (takeWhile (/= letter) "TCAG")

blocks :: [String]
blocks =
  words
    "Phe Phe Leu Leu Ser Ser Ser Ser Tyr Tyr stop stop Cys Cys stop Trp \
    \Leu Leu Leu Leu Pro Pro Pro Pro His His Gln Gln Arg Arg Arg Arg \
    \Ile Ile Ile Met Thr Thr Thr Thr Asn Asn Lys Lys Ser Ser Arg Arg \
    \Val Val Val Val Ala Ala Ala Ala Asp Asp Glu Glu Gly Gly Gly Gly"
