;; Who is first over 100 metres? Each runner is a promise, kept after as long as
;; the run takes (here fifty times as fast), and all of them run at once.
(def speeds ; metres in a second
  {"cat" 13, "cheetah" 29, "elephant" 7, "hare" 20, "human" 10.4})

(defn run [[runner speed]]
  (let [seconds (/ 100 speed)]
    (js/Promise.
      (fn [arrive]
        (js/setTimeout #(arrive [runner seconds]) (* 20 seconds))))))

(defn ^:async race [runners]
  (let [started (doall (map run runners))]
    (println "First:" (first (await (js/Promise.race started))))
    (doseq [[runner seconds] (sort-by second (await (js/Promise.all started)))]
      (println (.padEnd runner 9) (.repeat "■" seconds) (.toFixed seconds 1) "s"))))

(-> (race speeds)
    (.then #(println "All are there.")))

(println "Ready, steady, go! The program goes on while they run.")
