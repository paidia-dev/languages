;; Code is data too: a macro is a function from forms to a form.
(ns shapes
  (:require [goog.string :as gstring]
            [goog.string.format]))

(defmacro infix
  "Evaluates [a op b op c …] from left to right."
  [[first-operand & more]]
  (reduce (fn [left [op right]] (list op left right))
          first-operand
          (partition 2 more)))

(println (infix [1 + 2 * 3]))
(println (macroexpand-1 '(infix [1 + 2 * 3])))

;; A protocol, and two types that keep it.
(defprotocol Shape
  (area [shape] "The area of a shape."))

(defrecord Circle [radius]
  Shape
  (area [_] (* Math/PI radius radius)))

(defrecord Rectangle [width height]
  Shape
  (area [_] (* width height)))

(doseq [shape [(->Circle 1) (->Rectangle 2 3)]]
  (println (pr-str shape) (gstring/format "%.2f" (area shape))))
