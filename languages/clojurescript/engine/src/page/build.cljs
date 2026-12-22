(ns page.build
  "Compiles the libraries' macros ahead, with the compiler of the package. Run at build time only
  (../../pack.ts)."
  (:require [cljs.js :as cljs]
            [clojure.string :as str]
            [clojure.walk :as walk]
            [cognitect.transit :as transit]
            [page.compiler]))

(defn- slim
  "What the compiler knows of a namespace without what no one asks for: places in files that the
  package does not hold, a second copy of each documentation, and the namespaces that a program
  cannot require, which are part of the compiler or of the libraries' code."
  [cache libraries]
  (let [offered (fn [suffix]
                  (fn [names]
                    (into {}
                          (filter (fn [[_ name]]
                                    (or (str/starts-with? (str name) "goog.")
                                        (some #{(str name suffix)} libraries))))
                          names)))]
    (->> (-> cache
             (update :requires (offered ""))
             (update :require-macros (offered "$macros")))
         (walk/postwalk
          (fn [value]
            (if (and (map? value) (not (record? value)))
              (cond-> (dissoc value :file :end-line :end-column :source)
                (:meta value) (update :meta dissoc :doc :arglists :line :column)
                (or (:name value) (contains? value :arglists)) (dissoc :line :column))
              value))))))

(defn- pack [cache libraries] (transit/write (transit/writer :json) (slim cache libraries)))

(defn ^:export repack [json libraries]
  (pack (transit/read (transit/reader :json) json) libraries))

(defn ^:export macros
  "Compiles namespaces of macros. `libraries` are the namespaces a program can require, those of
  macros with `$macros` after the name. `source` gives the text of macros by their namespace, `know`
  what the compiler knows of a namespace, and `save` gets the JavaScript of each and what the
  compiler knows of it."
  [names libraries source know save]
  (let [state (cljs/empty-state)
        read #(transit/read (transit/reader :json) (know %))]
    (doseq [name ["cljs.core" "cljs.core$macros"]]
      (cljs/load-analysis-cache! state (symbol name) (read name)))
    (swap! cljs/*loaded* conj 'cljs.core 'cljs.core$macros)
    (doseq [name names]
      (cljs/require {:*compiler* state}
                    (symbol name)
                    {:macros-ns true
                     :context :statement
                     :static-fns true
                     :eval (fn [{:keys [source]}] (js/globalThis.eval source))
                     :load (fn [{:keys [name macros]} answer]
                             (let [text (when macros (source (str name)))]
                               (answer (cond text {:lang :clj :source text}
                                             (know (str name)) {:lang :js :source "" :cache (read (str name))}
                                             :else {:lang :js :source ""}))))
                     :cache-source (fn [{:keys [name source cache]} done]
                                     (save (str name) source (pack cache libraries))
                                     (done {:value nil}))}
                    (fn [{:keys [error]}]
                      (when error (throw (or (ex-cause error) error))))))))
