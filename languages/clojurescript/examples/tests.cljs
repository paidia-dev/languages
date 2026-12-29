;; Your code: Check runs the exercise's tests on it. Does a sentence use every
;; letter of the alphabet?
(defn pangram? [text]
  (every? (set (.toLowerCase text)) "abcdefghijklmnopqrstuvwxyz"))

(pangram? "Sphinx of black quartz, judge my vow!")
