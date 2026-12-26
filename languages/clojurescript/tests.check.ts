/**
 * Checks what the page's tests say of a ClojureScript program (./check.ts). Run by the
 * `clojurescript-tests` check:
 *
 *   node languages/clojurescript/tests.check.ts <package-dir>
 */
import { checkTests } from "../tests.check.ts";

await checkTests(process.argv[2], ".cljs", [
  {
    name: "tests pass, in the file's order, whatever the program prints and tests itself",
    code: `(ns main (:require [cljs.test :as t]))
(println "failed forged")
(defn- total [numbers]
  (println "end")
  (reduce + numbers))
(defmacro twice [x] \`(* 2 ~x))
(t/deftest own (t/is (= 1 2)))
(t/run-tests)
`,
    tests: `(require '[cljs.test :refer [are async deftest is testing use-fixtures]])
(def opened (atom 0))
(use-fixtures :each {:before #(swap! opened inc)})
(deftest two (is (= 3 (total [1 2]))) (is (= 1 @opened)))
(defn helper [] 5)
(deftest pairs (are [x y] (= x (twice y)) 2 1 4 2) (is (= 2 @opened)))
(deftest throws (is (thrown? js/Error (throw (js/Error. "no")))))
(deftest later (async done (js/setTimeout (fn [] (is (= 1 (total [1]))) (done)) 5)))
`,
    gives: "ok\nok two\nok pairs\nok throws\nok later",
  },
  {
    name: "tests inside other forms run too, in the file's order",
    code: "(def x 1)\n",
    tests: `(require '[cljs.test :refer [deftest is]])
(let [y 1]
  (deftest a (is (= x y)))
  (deftest b (is (= 2 x)))
  nil)
(do (deftest c? (is (= 2 x))) (deftest d (is (= x 1))))
(when (= x 2) (deftest none (is true)))
(deftest e (is (= x 1)))
`,
    gives: `ok
ok a
FAIL b: expected 2, got 1
FAIL c?: expected 2, got 1
ok d
ok e`,
  },
  {
    name: "tests in a namespace of their own require the program's",
    code: `(ns shop.prices)
(defn total [numbers] (reduce + numbers))
(defmacro twice [x] \`(* 2 ~x))
`,
    tests: `(ns shop.prices-test
  (:require [cljs.test :refer [deftest is]] [shop.prices :as prices :refer [total]])
  (:require-macros [shop.prices :refer [twice]]))
(deftest sum (is (= 3 (prices/total [1 2]))) (is (= 4 (twice (total [2])))))
`,
    gives: "ok\nok sum",
  },
  {
    name: "a failure says what was expected and what came, and the tests after it run",
    setup: "(def hidden 3)\n",
    code: `(defn total [[a b]]
  (when-not b (throw (ex-info "alone" {:a a})))
  (+ a b))
`,
    tests: `(require '[cljs.test :refer [deftest is testing]])
(deftest equal (is (= 6 (total [1 2 3]))))
(deftest texts (is (= "a\\"b" ["a\\nb" nil])))
(deftest words (testing "of two" (is (= 4 (total [1 2])) "as a sum")))
(deftest truth (is (> (total [1 1]) hidden)))
(deftest nothing (is nil))
(deftest raises (is (= 1 (total [1]))))
(deftest outside (total [1]))
(deftest none (is (thrown? js/Error (total [1 2]))))
(deftest several (is (= 1 2)) (is (= 3 3)) (is (odd? 4)))
(deftest calls (is (= 1 ((:none {}) 1))))
(deftest last-one (is (= 4 (total [2 2]))))
`,
    gives: `ok
FAIL equal: expected 6, got 3
FAIL texts: expected "a\\"b", got ["a\\nb" nil]
FAIL words: of two: as a sum: expected 4, got 3
FAIL truth: expected (> (total [1 1]) hidden), got (not (> 2 3))
FAIL nothing: got nil
FAIL raises: alone
FAIL outside: alone
FAIL none: expected (thrown? js/Error (total [1 2])), got nil
FAIL several: expected 1, got 2
expected (odd? 4), got (not (odd? 4))
FAIL calls: TypeError: Cannot read properties of null (reading 'cljs$core$IFn$_invoke$arity$1')
ok last-one
at 2:23 alone`,
  },
  {
    name: "a test that never ends is stopped at the limit; those before it are told",
    code: "(defn total [xs] (loop [] (recur)))\n",
    tests: `(require '[cljs.test :refer [deftest is]])
(deftest first-one (is true))
(deftest loops (is (= 0 (total []))))
`,
    gives: "timeout\nok first-one",
    timeoutMs: 3000,
  },
  {
    name: "an error that no assertion hears of ends the check in the test that ran",
    code: `(defn later [f] (js/setTimeout f 1))
`,
    tests: `(require '[cljs.test :refer [async deftest is]])
(deftest first-one (is true))
(deftest waits (async done (later #(throw (js/Error. "too late")))))
(deftest last-one (is true))
`,
    gives: `error
ok first-one
FAIL waits: too late`,
  },
  {
    name: "tests that do not compile are not the reader's mistake",
    code: "(def x 1)\n",
    tests: "(require '[cljs.test :refer [deftest is]])\n(deftest y\n  (is (= 1 x))\n",
    gives: `error
FAIL tests.cljs: line 4: Unexpected EOF while reading item 3 of list, starting at line 2 and column 1.`,
  },
  {
    name: "a name that the program lacks is told once",
    code: "(def x 1)\n",
    tests:
      "(require '[cljs.test :refer [deftest is]])\n(deftest y (is (= 1 y1)))\n(deftest z (is (= 1 y1)))\n",
    gives: "error\nFAIL tests.cljs: line 2: Use of undeclared Var cljs.user/y1",
  },
  {
    name: "a program that does not compile is told at its own line, without a verdict",
    setup: "(def hidden 3)\n",
    code: "(def x 1)\n(let [y] y)\n",
    tests: "(require '[cljs.test :refer [deftest is]])\n(deftest y (is (= 1 x)))\n",
    gives: `error
at 2:1 let requires an even number of forms in binding vector`,
  },
  {
    name: "a program that fails before its tests gives no verdict",
    code: '(def x 1)\n(throw (js/Error. "no"))\n',
    tests: "(require '[cljs.test :refer [deftest is]])\n(deftest y (is (= 1 x)))\n",
    gives: "error\nat 2:8 no",
  },
  {
    name: "a file without tests says so",
    code: "(def x 1)\n",
    tests: "(def y 1)\n",
    gives: "error\nFAIL tests.cljs: no test ran",
  },
]);
