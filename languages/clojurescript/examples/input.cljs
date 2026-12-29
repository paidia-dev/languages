;; Dice as players write them: 3d6+2 is three dice with six sides, and two more.
;; The input has a throw on each line: js/prompt gives the next one, as in a
;; browser, and nil after the last.
(ns dice)

(defn read-throw [text]
  (when-let [[_ n sides plus] (re-matches #"(\d*)d(\d+)([+-]\d+)?" text)]
    {:n (or (parse-long n) 1) :sides (parse-long sides) :plus (or (parse-long (or plus "")) 0)}))

(defn chances
  "How many ways there are to each sum."
  [{:keys [n sides plus]}]
  (reduce (fn [ways _]
            (apply merge-with + (for [side (range 1 (inc sides))]
                                  (update-keys ways #(+ % side)))))
          {plus 1}
          (range n)))

(doseq [text (take-while some? (repeatedly js/prompt))]
  (if-let [throw (read-throw text)]
    (let [ways (chances throw)
          sums (sort (keys ways))
          average (/ (+ (first sums) (last sums)) 2)]
      (println text "gives" (first sums) "to" (last sums) "and" average "on average"))
    (println text "is no throw of dice")))
