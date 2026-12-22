;; Compiles SCI and page.engine with ClojureScript's own compiler into one script. Run by
;; modules/languages/clojure.nix.
;;
;;   clojure.main build.clj <out.js> <cache-dir>
(require '[cljs.analyzer :as ana]
         '[cljs.build.api :as api])

(let [[out cache] *command-line-args*]
  (api/build "src"
             {:main 'page.engine
              :output-to out
              :output-dir cache
              :optimizations :advanced
              :infer-externs :auto
              :pretty-print false
              :language-in :ecmascript-next
              :language-out :ecmascript-next
              :warning-handlers [(fn [type env extra]
                                   (when-let [message (and (get ana/*cljs-warnings* type)
                                                           (ana/error-message type extra))]
                                     (throw (ex-info (ana/message env message) {}))))]}))
