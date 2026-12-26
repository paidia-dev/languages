(ns page.runtime
  "What a program runs on: `cljs.core` and the libraries it can require, compiled ahead. Each run
  loads this file afresh, so nothing of one run is in another. The functions here are the run
  worker's hold on it (../../../program.ts)."
  (:require [cljs.math]
            [cljs.pprint]
            [cljs.reader]
            [cljs.spec.alpha]
            [cljs.spec.gen.alpha]
            [cljs.spec.test.alpha]
            [cljs.test :as test]
            [clojure.core.reducers]
            [clojure.data]
            [clojure.datafy]
            [clojure.edn]
            [clojure.set]
            [clojure.string]
            [clojure.walk]
            [clojure.zip]
            [goog.array]
            [goog.math]
            [goog.object]
            [goog.string]
            [goog.string.format]))

(defn ^:export prepare
  "Sends what the program prints to `out` and `err`, and gives it its arguments."
  [out err argv]
  (set! *print-newline* true)
  (set! *print-fn* out)
  (set! *print-err-fn* err)
  (set! *command-line-args* (seq argv)))

(defn ^:export show
  "A value as the REPL prints it, of an endless sequence its start; nothing for nil."
  [value]
  (when (some? value)
    (binding [*print-length* (or *print-length* 100)
              *print-level* (or *print-level* 20)]
      (pr-str value))))

(defn ^:export printed
  "What `js/console.log` prints of a value: one of ClojureScript's, an `ex-info` too, as `prn` does and
  not as the object that JavaScript sees; any other as it is."
  [value]
  (if (implements? IPrintWithWriter value) (show value) value))

(defn ^:export describe
  "What an error that ended the program says: its message, and the data given to `ex-info`."
  [error]
  (let [kind (when (instance? js/Error error) (.-name error))
        data (not-empty (ex-data error))]
    #js {:message (if kind
                    (str (when-not (or (= "Error" kind) (instance? ExceptionInfo error)) (str kind ": "))
                         (ex-message error))
                    ;; Anything can be thrown.
                    (str "Thrown: " (show error)))
         :data (when data
                 (try
                   (binding [*print-length* 20] (show data))
                   ;; A lazy sequence in it may fail in turn.
                   (catch :default _ "The error's data cannot be printed.")))}))

(defn ^:export cause
  "What an error was made with as its cause, by `ex-info` or by JavaScript; nothing for none."
  [error]
  (when (instance? js/Error error) (.-cause error)))

;; A page's tests (../../../check.ts)

(defonce ^:private judging (volatile! nil))

(defn- failure
  "What a failed assertion says: of `(is (= expected actual))` the two values, of any other the form
  and what came of it; of an exception the exception itself."
  [{:keys [type message expected actual]}]
  (let [contexts (test/testing-contexts-str)
        said (remove empty? [contexts (when-not (= message "Uncaught exception, not in assertion.")
                                        message)])
        [_ [_ & values]] (when (and (seq? actual) (= 'not (first actual)) (seq? (second actual)))
                           actual)
        compared? (and (seq? expected) (= '= (first expected)) (= 2 (count values)))
        [expected got] (if compared? values [expected actual])
        ;; Of `(is nil)` the form is what came.
        expected (when-not (and (not compared?) (= expected got)) (or (show expected) "nil"))]
    (if (= :error type)
      #js {:message (apply str (interpose ": " said)) :error actual}
      (let [why #js {:message (apply str (interpose ": " said)) :got (or (show got) "nil")}]
        (when expected (unchecked-set why "expected" expected))
        why))))

(defmethod test/report [::judged :begin-test-var] [{:keys [var]}]
  (vswap! judging assoc :failures [])
  ((:begin @judging) (name (:name (meta var)))))
(defmethod test/report [::judged :fail] [m] (vswap! judging update :failures conj (failure m)))
(defmethod test/report [::judged :error] [m] (vswap! judging update :failures conj (failure m)))
(defmethod test/report [::judged :end-test-var] [_]
  ((:judged @judging) (into-array (:failures @judging))))

(defn ^:export judge
  "Runs `tests`, the functions that `deftest`s defined, with the fixtures of their namespaces. `begin` gets the name of
  each, `judged` its failures, `done` is called after the last. `fixtures` gives what `use-fixtures`
  left in a namespace under a name."
  [tests fixtures begin judged done]
  (vreset! judging {:begin begin :judged judged})
  (let [vars (map #(unchecked-get % "cljs$lang$var") tests)
        namespaces (distinct (map (comp :ns meta) vars))
        of (fn [kind]
             (into {} (map (fn [ns] [ns (fixtures (munge (str ns)) kind)])) namespaces))]
    (test/set-env! (assoc (test/empty-env ::judged)
                          :once-fixtures (of "cljs_test_once_fixtures")
                          :each-fixtures (of "cljs_test_each_fixtures")))
    (test/run-block (concat (test/test-vars-block vars) [(fn [] (done))]))))
