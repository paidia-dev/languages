(require '[cljs.test :refer [deftest is]])

(deftest capital-letters-count-too
  (is (= true (pangram? "The quick brown fox jumps over the lazy dog."))))

(deftest one-letter-is-missing
  (is (= false (pangram? "The quick brown fox jumps over the crazy dog."))))

(deftest nothing-is-no-pangram
  (is (= false (pangram? ""))))
