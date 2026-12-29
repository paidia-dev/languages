-- Can a proof use itself?
module Circle where

data Impossible : Set where

-- Whoever has this proof can prove everything. But Agda wants each
-- proof to come to an end, and this one goes in a circle.
proof : Impossible
proof = proof
