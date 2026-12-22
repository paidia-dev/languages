;; Data in, data out: the words of a text and how often each occurs.
(ns words
  (:require [clojure.string :as str]))

(def text
  "Whether I shall turn out to be the hero of my own life, or whether that station
  will be held by anybody else, these pages must show.")

(defn words
  "The words of a text, in lower case."
  [text]
  (re-seq #"\w+" (str/lower-case text)))

(println "Longest:" (apply max-key count (words text)))

;; Each step gets the result of the one before. The last form's value is shown below the output.
(->> (words text)
     frequencies
     (sort-by (juxt (comp - val) key))
     (take 5))
