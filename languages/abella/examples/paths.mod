module paths.

edge a b.
edge b c.

path X X.
path X Z :- edge X Y, path Y Z.
