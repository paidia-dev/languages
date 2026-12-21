# A function takes filters; `reduce` folds what a filter gives into one value.
def total(f): reduce .[] as $x (0; . + ($x | f));

# `recurse` runs without end, `limit` takes the first results.
def fibonacci: [0, 1] | recurse([.[1], .[0] + .[1]]) | .[0];

[limit(10; fibonacci)]
| { numbers: ., sum: total(.), "sum of squares": total(. * .) }
