;; Noughts and crosses. A move does
;; not change a board, it makes a
;; new one. So the whole game is
;; kept, and undo is a look back.
(ns game (:require [clojure.string :as str]))

(defn play
  "Every board of a game that goes on from `board`."
  [board marks moves]
  (reductions (fn [b [square mark]] (assoc b square mark))
              board
              (map vector moves marks)))

(defn show [boards]
  (doseq [row [0 3 6]]
    (println (str/join "  " (map #(str/join (subvec % row (+ row 3)))
                                 boards)))))

(def empty-board (vec (repeat 9 "·")))
(def game (play empty-board (cycle "XO") [4 0 8 1 2 5 6]))
(show (rest game))

(println "\nBack to the third. O does better:")
(show (play (nth game 3) (cycle "OX") [2 1 7 5 3 6]))
