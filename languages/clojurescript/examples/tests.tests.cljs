(require '[cljs.test :refer [deftest is]])

(deftest adds-the-numbers
  (is (= 6 (total [1 2 3]))))

(deftest order-does-not-matter
  (is (= (total [1 2 3]) (total [3 1 2]))))

(deftest nothing-is-zero
  (is (= 0 (total []))))
