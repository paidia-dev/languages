;; What a page's reader types: js/prompt gives the next line of their input, as in a browser, and
;; nil after the last. *command-line-args* holds their arguments.
(ns totals
  (:require [clojure.string :as str]))

(println "Arguments:" (str/join ", " *command-line-args*))

(let [lines (take-while some? (repeatedly js/prompt))
      numbers (keep parse-long lines)]
  (println (count numbers) "numbers," (reduce + numbers) "in all"))
