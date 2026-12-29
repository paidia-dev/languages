(import (chibi test))

(test "each bracket finds its partner" #t (balanced? "f(a[1], {b})"))

(test "one is never closed" #f (balanced? "(display (car xs)"))

(test "the kinds must not cross" #f (balanced? "([)]"))
