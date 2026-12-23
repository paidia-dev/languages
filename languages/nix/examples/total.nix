# The sum of the values of an attribute set.
set: builtins.foldl' builtins.add 0 (builtins.attrValues set)
