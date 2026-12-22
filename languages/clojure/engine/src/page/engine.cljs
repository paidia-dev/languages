(ns page.engine
  "SCI, the Small Clojure Interpreter, as the two workers of its package use it: `analyse` for the
  language worker reads and resolves a document and runs nothing of it, `run` runs a program."
  (:require-macros [page.special :as special])
  (:require [cljs.math]
            [clojure.data]
            [clojure.string :as str]
            [clojure.tools.reader.reader-types :as reader]
            [clojure.zip]
            [goog.string.format]
            [sci.configs.cljs.pprint :as pprint]
            [sci.configs.cljs.test :as test]
            [sci.configs.clojure-1-11 :as newer]
            [sci.core :as sci]
            [sci.ctx-store :as store]
            [sci.impl.analyzer :as analyzer]
            [sci.impl.types :as types]
            [sci.pprint]))

;; How values print

;; ClojureScript prints an object by its constructor's name, which the compiler has shortened to
;; nothing a reader knows. These print by what they are.
(extend-protocol IPrintWithWriter
  sci.lang/Type
  (-pr-writer [type writer _] (-write writer (str type)))
  sci.lang/Namespace
  (-pr-writer [ns writer _] (-write writer (str "#object[Namespace " ns "]")))
  function
  (-pr-writer [f writer _]
    ;; The browser's own, such as Number, which (type 1) gives, have names.
    (let [name (.-name ^js f)]
      (-write writer (str "#object[" (if (re-matches #"[A-Z][A-Za-z]{2,}" name) name "Function")
                          "]")))))

;; The program's input and output

(defn- written
  "A place to print to: what `*out*` and `*err*` hold. `write` gets the text."
  [write]
  #js {:write (fn [text] (write (str text)))
       :append (fn [text] (write (str text)))
       :flush (fn [])})

(defn- printer
  "SCI's print functions print here. As in Clojure, `*out*` says where: `(binding [*out* *err*] …)`."
  [text]
  (.write ^js @sci/out text))

(def ^:private core (sci/create-ns 'clojure.core nil))

(defn- read-line*
  [in]
  (when (some? (reader/peek-char in))
    (loop [line (js/Array.)]
      (let [c (reader/read-char in)]
        (if (or (nil? c) (= "\n" c))
          (str/replace (.join line "") #"\r$" "")
          (do (.push line c) (recur line)))))))

(defn read-line
  "Reads the next line from stream that is the current value of *in* ."
  []
  (read-line* @sci/in))

(defn line-seq
  "Returns the lines of text from rdr as a lazy sequence of strings."
  [rdr]
  (when-let [line (read-line* rdr)]
    (cons line (lazy-seq (line-seq rdr)))))

(defn slurp
  "Reads what is left of *in* and returns it as a string. There are no files to read here."
  [in]
  (if (identical? in @sci/in)
    (loop [text (js/Array.)]
      (if-let [c (reader/read-char in)]
        (do (.push text c) (recur text))
        (.join text "")))
    (throw (ex-info "slurp reads only *in*: a page has no files" {}))))

(defn ^:sci/macro with-in-str
  "Evaluates body in a context in which *in* is bound to a fresh reader of the string s."
  [_ _ s & body]
  `(binding [~'clojure.core/*in* (~'clojure.core/string-reader ~s)] ~@body))

(defn format
  "Formats a string using JavaScript's format of the Closure library: %s, %d, %i, %u and %f, with
  flags, width and precision; %n is a newline and %% a percent sign."
  [fmt & args]
  (apply goog.string.format (str/replace fmt #"%[%n]" {"%%" "%%" "%n" "\n"}) args))

(defn printf
  "Prints formatted output, as per format"
  [fmt & args]
  (.write ^js @sci/out (apply format fmt args))
  nil)

(def ^:private command-line-args (sci/new-dynamic-var '*command-line-args* nil {:ns core}))

(def ^:private pprint-ns (sci/create-ns 'cljs.pprint nil))

(defn- limited
  "A function of `cljs.pprint` that also heeds the program's `*print-length*` and `*print-level*`."
  [f]
  (fn [& args]
    (binding [*print-length* @sci/print-length
              *print-level* @sci/print-level]
      (apply f args))))

(defn- context
  "A fresh world for one program."
  []
  (sci/init
   {:features #{:cljs}
    :ns-aliases {'clojure.pprint 'cljs.pprint
                 'clojure.test 'cljs.test}
    :namespaces
    {'clojure.core (merge (get newer/namespaces 'clojure.core)
                          {'read-line (sci/copy-var read-line core)
                           'line-seq (sci/copy-var line-seq core)
                           'slurp (sci/copy-var slurp core)
                           'string-reader (sci/new-var 'string-reader sci/reader
                                                       {:ns core :private true})
                           'with-in-str (sci/copy-var with-in-str core)
                           'format (sci/copy-var format core)
                           'printf (sci/copy-var printf core)
                           '*command-line-args* command-line-args})
     'clojure.data (sci/copy-ns clojure.data (sci/create-ns 'clojure.data nil))
     'clojure.math (sci/copy-ns cljs.math (sci/create-ns 'clojure.math nil))
     'clojure.zip (sci/copy-ns clojure.zip (sci/create-ns 'clojure.zip nil))
     'cljs.pprint
     (merge pprint/cljs-pprint-namespace
            {'pprint (sci/new-var 'pprint (limited pprint/pprint)
                                  {:ns pprint-ns
                                   :arglists '([object])
                                   :doc "Pretty print object to *out*."})
             'print-table (sci/new-var 'print-table (limited pprint/print-table)
                                       {:ns pprint-ns
                                        :arglists '([rows] [ks rows])
                                        :doc "Prints a collection of maps in a textual table."})
             'cl-format (sci/new-var 'cl-format (limited pprint/cl-format)
                                     {:ns pprint-ns
                                      :arglists '([writer format-in & args])
                                      :doc "Common Lisp's format; a writer of true prints, nil gives a string."})})
     'cljs.test test/cljs-test-namespace}
    :classes {'js js/globalThis
              :allow :all
              'Math js/Math
              ;; JavaScript has one class of errors.
              'Exception js/Error
              'Throwable js/Error}}))

;; Running

(def ^:private main "main.clj")

(defn- calls
  "The calls of the program that an error came through, the innermost first. Those inside SCI and
  its libraries say nothing of the program and are left out."
  [error]
  (->> (sci/stacktrace error)
       (filter (fn [{:keys [file line]}] (and line (str/ends-with? (str file) ".clj"))))
       (map (fn [{:keys [ns name file line column local]}]
              #js {:name (str ns (when name (str "/" name)) (when local (str "#" local)))
                   :file file
                   :line line
                   :column column}))
       (reduce (fn [found ^js call]
                 ;; A call and the form around it on one line are one step for the reader.
                 (let [before ^js (peek found)]
                   (if (and before
                            (= (.-name before) (.-name call))
                            (= (.-line before) (.-line call)))
                     found
                     (conj found call))))
               [])
       into-array))

(defn- thrown
  "What an error says: its message, its place, the data given to `ex-info`, and its calls."
  [error]
  (let [data (when (instance? ExceptionInfo error) (ex-data error))
        own? #(not (contains? #{:sci/error :sci.error/parse :edamame/error} (:type %)))
        cause (or (when-not (own? data) (ex-cause error)) error)
        kind (.-name ^js cause)
        given (when (instance? ExceptionInfo cause) (ex-data cause))]
    #js {:message (str (when-not (contains? #{nil "Error" ""} kind) (str kind ": "))
                       (or (.-message ^js error) (pr-str error)))
         :file (:file data)
         :line (:line data)
         :column (:column data)
         :data (when (and (seq given) (own? given))
                 (sci/binding [sci/print-length 20] (pr-str given)))
         :calls (if (own? data) #js [] (calls error))}))

(defn- evaluate
  "Runs the forms of a text one by one, as Clojure loads a file, and gives the last one's value."
  [ctx file text]
  (sci/binding [sci/file file]
    (let [in (sci/reader text)]
      (loop [value nil]
        (let [form (sci/parse-next ctx in)]
          (if (= :sci.core/eof form)
            value
            (recur (sci/eval-form ctx form))))))))

(defn- shown
  "A value as the REPL prints it, of an endless sequence its start. A definition's var says nothing."
  [value]
  (when-not (or (nil? value) (instance? sci.lang/Var value))
    (binding [*print-length* 100
              *print-level* 20]
      (pr-str value))))

(defn ^:export run
  "Runs a program after `setup`. `write` gets each piece it prints with its stream, 1 or 2. Gives
  the last form's value as text, or the error that ended the program."
  [setup text argv stdin write]
  (let [ctx (context)
        out (written #(write 1 %))
        err (written #(write 2 %))]
    (store/with-ctx ctx
      (sci/binding [sci/out out
                    sci/err err
                    sci/in (sci/reader stdin)
                    sci/print-fn printer
                    sci/print-newline true
                    sci/ns @sci/ns
                    command-line-args (seq argv)]
        (try
          (evaluate ctx "setup.clj" setup)
          #js {:value (shown (evaluate ctx main text))}
          (catch :default error
            #js {:error (thrown error)}))))))

;; The editor

(def ^:private loads '#{ns require use import alias refer in-ns refer-clojure})
(def ^:private types '#{defprotocol defrecord deftype})
(def ^:private dynamic '#{eval load-string intern})

(defn- evaluated?
  "Whether SCI has to evaluate a form to know the names it gives."
  [form]
  (and (seq? form) (or (contains? types (first form)) (contains? loads (first form)))))

(defn- parts
  "A form and every form in it, but for what is quoted."
  [form]
  (tree-seq #(and (coll? %) (not (and (seq? %) (= 'quote (first %))))) seq form))

(defn- inert?
  "Whether evaluating a form that defines a type or loads a namespace runs nothing of the
  document's: metadata, and of `require` the arguments, are expressions."
  [form]
  (let [parts (parts form)]
    (and (not-any? #(some seq? (tree-seq coll? seq (dissoc (meta %) :line :column))) parts)
         (or (contains? types (first form))
             (= 'ns (first form))
             (every? #(or (not (seq? %)) (identical? % form) (= 'quote (first %))) parts)))))

(defn- defined
  "The name that a `def…` form gives, with what the form says of it as metadata."
  [form]
  (when (seq? form)
    (let [[head sym & more] form
          body (drop-while #(or (string? %) (map? %)) more)]
      (when (and (symbol? head) (str/starts-with? (name head) "def") (simple-symbol? sym))
        (with-meta sym
          (merge (meta form)
                 (meta sym)
                 {:file main :name sym}
                 (when (and (string? (first more)) (next more)) {:doc (first more)})
                 (when (contains? '#{defn defn- defmacro} head)
                   {:arglists (if (vector? (first body)) [(first body)] (map first (filter seq? body)))
                    :macro (= 'defmacro head)})))))))

(defn- declare-name
  "Makes a name the document defines known, as nothing of the document is evaluated."
  [ctx sym]
  (alter-meta! (sci/intern ctx @sci/ns sym) merge (meta sym)))

(defn- resolve-form
  "Analyses a form as SCI does before it runs it: every name in it must exist, and what it defines
  exists from then on. Nothing of the document runs. Only what defines a type or loads one of the
  built-in namespaces is evaluated, since SCI knows its names no sooner."
  [ctx form]
  (cond
    (and (seq? form) (= 'do (first form))) (run! #(resolve-form ctx %) (rest form))
    (evaluated? form) (when (inert? form) (sci/eval-form ctx form))
    :else
    ;; `sci.impl.interpreter/eval-form*`, up to where it evaluates.
    (let [top (gensym)
          analysed (analyzer/analyze (assoc ctx
                                            :parents [top 0]
                                            :closure-bindings (volatile! {top {0 {:syms {}}}}))
                                     form true)]
      (when (instance? types/EvalForm analysed)
        (resolve-form ctx (types/getVal analysed))))))

(defn- check-form
  "Adds a form's error to `errors`. Gives whether every name it defines is known: if not, a later
  name that does not exist may be one of these, and is not reported."
  [ctx errors certain? form]
  (try
    (resolve-form ctx form)
    (and certain?
         (not-any? dynamic (filter symbol? (parts form)))
         (or (not (evaluated? form)) (inert? form)))
    (catch :default error
      (let [found (thrown error)]
        (when (or certain? (not (re-find #"Unable to resolve" (.-message ^js found))))
          (.push errors found)))
      (and certain? (not (evaluated? form))))))

(defonce ^:private current (volatile! nil))

(defn ^:export analyse
  "The document's errors, as `run` words them. Hover, completion and definition then answer about
  this document."
  [text]
  (let [ctx (context)
        errors #js []
        nowhere (written (fn [_]))]
    (store/with-ctx ctx
      (sci/binding [sci/out nowhere
                    sci/err nowhere
                    sci/in (sci/reader "")
                    sci/print-fn (fn [_])
                    sci/file main
                    sci/ns @sci/ns]
        (try
          (let [in (sci/reader text)]
            (loop [macros #{} certain? true]
              (let [form (sci/parse-next ctx in)]
                (when-not (= :sci.core/eof form)
                  (let [sym (defined form)
                        ;; Expanding the document's own macro would run it: its use is only read,
                        ;; and what that may define is not known.
                        certain? (if (some macros (filter symbol? (parts form)))
                                   (and certain? (some? sym))
                                   (check-form ctx errors certain? form))]
                    (when sym (declare-name ctx sym))
                    (recur (if (:macro (meta sym)) (conj macros sym) macros) certain?))))))
          (catch :default error
            (.push errors (thrown error))))
        (vreset! current {:ctx ctx :ns @sci/ns})))
    errors))

(defn- described [sym var]
  (let [{:keys [name ns arglists doc macro line column file]} (meta var)]
    #js {:name (str (or name sym))
         :ns (some-> ns sci/ns-name str)
         :arglists (when arglists (into-array (map pr-str arglists)))
         :doc doc
         :macro (boolean macro)
         :function (or (boolean arglists) (fn? (try @var (catch :default _ nil))))
         :line (when (= main file) line)
         :column (when (= main file) column)}))

(def ^:private special-docs (special/docs))

(defn ^:export describe
  "What is known of a name in the document analysed last."
  [text]
  (when-let [{:keys [ctx ns]} @current]
    (store/with-ctx ctx
      (sci/binding [sci/ns ns]
        (let [sym (symbol text)
              found (try (sci/resolve ctx sym) (catch :default _ nil))]
          (cond
            (instance? sci.lang/Var found) (described sym found)
            (contains? special-docs sym)
            (let [{:keys [forms doc]} (get special-docs sym)]
              #js {:name text :arglists (into-array (map pr-str forms)) :doc doc :special true})))))))

(defn ^:export complete
  "The names that a prefix can become: those of the namespace before its `/`, or the document's own,
  Clojure's and the prefixes of the namespaces it has loaded."
  [prefix]
  (when-let [{:keys [ctx ns]} @current]
    (store/with-ctx ctx
      (sci/binding [sci/ns ns]
        (let [publics (fn [ns-form] (sci/eval-string* ctx (str "(ns-publics " ns-form ")")))
              listed (fn [vars before own?]
                       (for [[sym var] vars]
                         (doto (described sym var)
                           (unchecked-set "label" (str before sym))
                           (unchecked-set "own" own?))))
              refers (into {} (remove #(= "clojure.core" (str (:ns (meta (val %))))))
                           (sci/eval-string* ctx "(ns-refers *ns*)"))
              [_ alias] (re-matches #"(.+)/.*" prefix)
              aliases (sci/eval-string* ctx "(ns-aliases *ns*)")]
          (into-array
           (if alias
             (when-let [target (or (get aliases (symbol alias))
                                   (sci/find-ns ctx (symbol alias)))]
               (listed (publics (str "'" (sci/ns-name target))) (str alias "/") true))
             (concat
              (listed (sci/eval-string* ctx "(ns-interns *ns*)") "" true)
              (listed refers "" true)
              (listed (publics "'clojure.core") "" false)
              (for [[sym {:keys [doc]}] special-docs]
                #js {:label (str sym) :name (str sym) :doc doc :special true})
              (for [[sym _] aliases]
                #js {:label (str sym "/") :namespace true})))))))))
