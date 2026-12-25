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
            [cljs.test]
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
