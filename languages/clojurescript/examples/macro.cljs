;; Code is data: a macro gets the words as they stand and gives back a form.
;; So `miles` and `to` need not mean anything to the language.
(ns units
  (:require [goog.string :as gstring] [goog.string.format]))

(def in-metres
  '{cm 0.01, inches 0.0254, feet 0.3048, km 1000, miles 1609.344, furlongs 201.168})

(defmacro convert [n from _to to]
  `(* ~n (/ (in-metres '~from) (in-metres '~to))))

(defmacro ask [question]
  `(println '~question "=" (gstring/format "%.2f" ~question)))

(ask (convert 26.2188 miles to km))
(ask (convert 6 feet to cm))
(ask (convert 1 miles to furlongs))

;; What the program holds instead of those words:
(macroexpand-1 '(convert 6 feet to cm))
