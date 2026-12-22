;; What a page's reader types: *in* is their input, *command-line-args* their arguments.
(ns totals
  (:require [clojure.string :as str]))

(println "Arguments:" (str/join ", " *command-line-args*))

(let [numbers (keep parse-long (line-seq *in*))]
  (printf "%d numbers, %d in all%n" (count numbers) (reduce + numbers)))
