(import (chibi test))

(test "adds the numbers" 6 (total '(1 2 3)))

(test "the order does not matter" (total '(1 2 3)) (total '(3 1 2)))

(test "the sum of nothing is zero" 0 (total '()))
