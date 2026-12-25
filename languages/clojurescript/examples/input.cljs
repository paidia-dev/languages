;; Type numbers into the input, one on each line: js/prompt gives the next line, as in a browser, and
;; nil after the last. *command-line-args* holds the arguments you give.
(ns totals
  (:require [clojure.string :as str]))

(println "Arguments:" (str/join ", " *command-line-args*))

(let [lines (take-while some? (repeatedly js/prompt))
      numbers (keep parse-long lines)]
  (println (count numbers) "numbers," (reduce + numbers) "in all"))
