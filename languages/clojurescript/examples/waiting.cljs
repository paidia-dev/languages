;; A function marked ^:async gives a promise, and `await` waits for one inside it.
(defn after
  "A promise of `value`, kept after `ms` milliseconds."
  [ms value]
  (js/Promise. (fn [resolve] (js/setTimeout #(resolve value) ms))))

(defn ^:async greet [names]
  (doseq [name names]
    (println "Hello," (await (after 50 name)))))

(-> (greet ["Ada" "Grace"])
    (.then #(println "Both greeted.")))

(println "The program goes on, and the run waits for its timers.")
