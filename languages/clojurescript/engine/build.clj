;; Compiles ClojureScript itself with its own compiler, as three scripts: `runtime.js`, what a
;; program runs on; `compiler.js`, the compiler on top of it; and `build.js`, for pack.ts. Run by
;; modules/languages/_clojurescript/engine.nix.
;;
;;   clojure.main build.clj <out-dir>
;;
;; The Closure compiler's simple optimizations keep every name, as a program compiled in the browser
;; needs them.
(require '[cljs.analyzer :as ana]
         '[cljs.build.api :as api])

(let [[out] *command-line-args*
      module (fn [name on & more]
               (cond-> {:entries (into #{(symbol (str "page." name))} more)
                        :output-to (str out "/" name ".js")}
                 on (assoc :depends-on #{on})))]
  (api/build "src"
             {:output-dir out
              :optimizations :simple
              :modules {:runtime (module "runtime" nil)
                        ;; Without these the Closure compiler puts what only the compiler uses in
                        ;; the part that every module shares.
                        :compiler (module "compiler" :runtime
                                          'cljs.analyzer
                                          'cljs.analyzer.api
                                          'cljs.analyzer.impl
                                          'cljs.analyzer.impl.namespaces
                                          'cljs.analyzer.passes
                                          'cljs.analyzer.passes.and-or
                                          'cljs.analyzer.passes.lite
                                          'cljs.compiler
                                          'cljs.core$macros
                                          'cljs.env
                                          'cljs.source-map
                                          'cljs.source-map.base64
                                          'cljs.source-map.base64-vlq
                                          'cljs.tagged-literals
                                          'cljs.tools.reader
                                          'cljs.tools.reader.impl.commons
                                          'cljs.tools.reader.impl.errors
                                          'cljs.tools.reader.impl.inspect
                                          'cljs.tools.reader.impl.utils
                                          'cljs.tools.reader.reader-types)
                        :build (module "build" :compiler)}
              :static-fns true
              :pretty-print false
              ;; What is known of `cljs.core` comes from libraries.json, not from inside the script.
              :dump-core false
              ;; What the compiler knows of each library, which it needs in the browser too.
              :cache-analysis true
              :cache-analysis-format :transit
              :language-in :ecmascript-next
              :language-out :ecmascript-next
              :warning-handlers
              [(fn [type env extra]
                 (when-let [message (and (get ana/*cljs-warnings* type)
                                         ;; The compiler's own namespaces.
                                         (some-> env :ns :name str (.startsWith "page."))
                                         (ana/error-message type extra))]
                   (throw (ex-info (ana/message env message) {}))))]}))
