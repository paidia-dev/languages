;; An error ends the run with its place, its data and the calls it came through.
(def tunings
  {:violin "G D A E", :guitar "E A D G B E", :ukulele "G C E A"})

(defn tuning [instrument]
  (or (tunings instrument)
      (throw (ex-info (str "No tuning for " instrument) {:known (keys tunings)}))))

(defn tune [instruments]
  (doseq [instrument instruments]
    (println (name instrument) "-" (tuning instrument))))

;; The last one is a text and not a keyword, so the map does not know it.
(tune [:violin :ukulele "guitar"])
