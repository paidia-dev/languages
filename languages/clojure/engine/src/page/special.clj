(ns page.special
  "ClojureScript's documentation of its special forms, which exists only in its compiler."
  (:require [cljs.repl]))

(defmacro docs
  "The map of a special form's symbol to its `:forms` and `:doc`."
  []
  (list 'quote @(resolve 'cljs.repl/special-doc-map)))
