;; An error ends the run with its place, its data and the calls it came through.
(defn price [prices item]
  (or (prices item)
      (throw (ex-info (str "No price for " (name item)) {:known (keys prices)}))))

(defn total [prices items]
  (reduce (fn [sum item] (+ sum (price prices item)))
          0
          items))

(def prices {:apple 30, :pear 45})

(println (total prices [:apple :apple :pear]))
(println (total prices [:apple :plum]))
