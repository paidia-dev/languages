;; clojure.test: `is` says what it expected and what it got.
(ns roman-test
  (:require [clojure.test :refer [are deftest is run-tests testing]]))

(def numerals
  [[10 "X"] [9 "IX"] [5 "V"] [4 "IV"] [1 "I"]])

(defn roman [n]
  (loop [n n, text ""]
    (if-let [[value letters] (first (filter #(>= n (first %)) numerals))]
      (recur (- n value) (str text letters))
      text)))

(deftest small-numbers
  (are [n text] (= text (roman n))
    1 "I"
    4 "IV"
    14 "XIV"))

(deftest large-numbers
  (testing "above the table"
    (is (= "L" (roman 50)))))

(run-tests)
