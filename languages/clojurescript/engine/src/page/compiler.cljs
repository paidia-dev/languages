(ns page.compiler
  "ClojureScript's own compiler, `cljs.js` and what it is made of, as the two workers use it. It
  gives JavaScript and never evaluates any: `open` takes a program, `step` compiles it form by
  form and stops at each macro the program defines, for the caller to evaluate it."
  (:require-macros [page.special :as special])
  (:require [cljs.analyzer :as ana]
            [cljs.compiler :as comp]
            [cljs.env :as env]
            [cljs.js :as cljs]
            [cljs.tagged-literals :as tags]
            [cljs.tools.reader :as reader]
            [cljs.tools.reader.reader-types :as types]
            [clojure.string :as str]
            [cognitect.transit :as transit]
            [goog.object :as gobject]))

(defonce ^:private state (cljs/empty-state))

;; The libraries

(defonce ^:private caches (volatile! nil))
(defonce ^:private codes (volatile! nil))
(defonce ^:private base (volatile! nil))

(defn- known
  "What the compiler knows of a namespace compiled ahead."
  [name]
  (some->> (gobject/get @caches name) (transit/read (transit/reader :json))))

(defn- value-of
  "What a form that a library's macro evaluates means: `cljs.spec.test.alpha/instrument` takes
  quoted names, which it wants as it is compiled. That needs no evaluation."
  [form]
  (cond
    (and (seq? form) (= 'quote (first form))) (second form)
    (or (vector? form) (set? form)) (into (empty form) (map value-of) form)
    (seq? form)
    (let [expanded (ana/macroexpand-1
                    (assoc (ana/empty-env) :ns (ana/get-namespace ana/*cljs-ns*)) form)]
      (if (identical? form expanded)
        (throw (ex-info (str "Quoted names are needed here, not " (pr-str form)) {}))
        (recur expanded)))
    (symbol? form) (throw (ex-info (str "A quoted name is needed here, not " form) {}))
    :else form))

(defn ^:export start
  "`knowledge` holds what the compiler knows of each namespace a program can use, as Transit;
  `macros` a function for each namespace of macros, which defines them."
  [knowledge macros]
  (vreset! caches knowledge)
  (vreset! codes macros)
  (set! *eval* value-of)
  (doseq [name ["cljs.core" "cljs.core$macros"]]
    (cljs/load-analysis-cache! state (symbol name) (known name)))
  (vreset! base @state))

(defn- macros-of [ns] (symbol (str ns "$macros")))

(defonce ^:private program (volatile! nil))

(defn- load-library
  "Answers `cljs.js`, which asks for a namespace it meets."
  [{:keys [name macros]} answer]
  (let [full (str (if macros (macros-of name) name))]
    (answer
     (cond
       (gobject/get @caches full) {:lang :js :cache (known full) :code (gobject/get @codes full)}
       ;; A namespace of the program's own, which its later texts name: it is there.
       (contains? (::ana/namespaces @state) (symbol full)) {:lang :js}
       ;; Parts of the Closure library: nothing is known of them but that they are there.
       (and (not macros) (str/starts-with? full "goog.") (find-ns-obj name)) {:lang :js}
       ;; A program may name its own namespace as the source of its macros.
       (and macros (= name (:entering @program))) {:lang :js}))))

(defn- options [ns]
  {:ns ns
   :load load-library
   :eval (fn [{:keys [code]}] (when code (code)))
   :context :statement})

;; What is wrong with a program

(defn- report
  [severity message place]
  (let [{:keys [problems file]} @program
        {:keys [line column]} place
        ;; Where the compiler keeps a namespace's macros is no name of the program's.
        message (str/replace message "$macros/" "/")
        problem [severity message line column]]
    ;; The compiler looks at some forms twice.
    (when-not (contains? @problems problem)
      (vswap! problems conj problem)
      (.push (:found @program)
             #js {:severity severity :message message :file file :line line :column column}))))

(defn- place-of
  "Where an error of the compiler, or of the reader, which has read the character already, is."
  [error]
  (let [{:keys [line column col] :as data} (ex-data error)
        line (or (:clojure.error/line data) line)]
    (when line
      {:line line
       :column (or (:clojure.error/column data) column (when col (max 1 (dec col))) 1)})))

(defn- plain
  "A message without the place that the compiler or the reader writes into it. To call a number or
  a string is said as the compiler says it of nil."
  [message]
  (-> message
      (str/replace #"^\S+\.cljs \[line -?\d+, col \d+\] " "")
      (str/replace #" at line -?\d+ \S+\.cljs$" "")
      (str/replace #"^No protocol method IWithMeta\.-with-meta defined for type (\w+): [\s\S]*"
                   "Can't call a $1")))

(defn- report-error
  "An error that ended a form: the innermost message, which is the plainest, at the innermost place."
  [error]
  (let [chain (take-while some? (iterate ex-cause error))]
    (report "error"
            (if-let [message (ex-message (last chain))]
              (plain message)
              (str "Thrown: " (pr-str (last chain))))
            (or (last (keep place-of chain)) (:at @program)))))

(defn- warned
  "Takes the compiler's warnings."
  [type env extra]
  (when (and (get ana/*cljs-warnings* type)
             ;; Meant for libraries.
             (not= :single-segment-namespace type))
    (let [{:keys [ns editor? doubt]} @program
          {:keys [prefix suffix]} extra
          unknown? (= :undeclared-var type)]
      (cond
        (and unknown? (= (macros-of ns) prefix)
             (get-in @state [::ana/namespaces ns :defs suffix]))
        (report "error"
                (str "A macro cannot use " suffix ": it runs while the program is compiled, when "
                     "only libraries and other macros are there")
                env)

        (and unknown? editor? @doubt)
        (when (= :new @doubt)
          (vreset! doubt :told)
          (report "hint"
                  (str "A macro of this document may define " suffix ". The editor runs no macro of "
                       "the document, so it marks no unknown name from here on.")
                  env))

        :else
        (report "warning" (ana/error-message type extra) env)))))

;; Reading

(def ^:private eof (js-obj))

(defn- resolve-symbol
  "The full name of a symbol in a syntax quote."
  [sym]
  (if (str/starts-with? (str sym) ".")
    sym
    (let [full (ana/resolve-symbol sym)]
      (symbol (some-> (namespace full) (str/replace "$macros" "")) (name full)))))

(defn- read-form [in ns]
  (binding [*ns* (create-ns ns)
            reader/*alias-map* (ana/get-aliases ns)
            reader/*data-readers* tags/*cljs-data-readers*
            reader/resolve-symbol resolve-symbol]
    (reader/read {:eof eof :read-cond :allow :features #{:cljs}} in)))

(def ^:private entering
  '#{ns require use import require-macros use-macros refer-clojure require-global refer-global})

(defn- head [form] (when (and (seq? form) (symbol? (first form))) (first form)))

(defn- defines
  "The name that a `def…` form gives."
  [form]
  (when (and (some-> (head form) name (str/starts-with? "def")) (simple-symbol? (second form)))
    (second form)))

;; Compiling

(defn- analyse [form ns]
  (ana/analyze (assoc (ana/empty-env) :ns (ana/get-namespace ns) :context :return) form nil
               {:static-fns true}))

(defn- tests-in
  "The namespace and the name of each test that a form defines, as JavaScript spells them: a `deftest` may
  stand in a `let` or a `do`."
  [ast]
  (->> (tree-seq map? (fn [node] (mapcat #(let [child (get node %)] (if (map? child) [child] child))
                                         (:children node)))
                 ast)
       (filter #(and (= :def (:op %)) (:test %)))
       (map (fn [{sym :name}] #js [(munge (namespace sym)) (munge (name sym))]))))

(defn- unit
  "A form as JavaScript, the body of a function that gives its value."
  [form ns ast]
  (binding [comp/*source-map-data* (atom {:source-map (sorted-map) :gen-col 0 :gen-line 0})]
    (let [code (with-out-str
                 ;; After a definition the compiler may set more, its `:test`: a `return` would be
                 ;; too early.
                 (comp/emit (cond-> ast (= :def (:op ast)) (assoc-in [:env :context] :statement))))
          {:keys [file at]} @program
          name (or (defines form) (when (= 'declare (head form)) (second form)))]
      #js {:code code
           :places (:source-map @comp/*source-map-data*)
           :file file
           :line (:line at)
           :column (:column at)
           :tests (into-array (tests-in ast))
           :name (when name (str ns "/" name))})))

(defn- enter
  "Compiles a form that opens or changes a namespace, whose code is only that the namespace exists."
  [form ns]
  (vswap! program assoc :entering (if (= 'ns (head form)) (second form) ns))
  (let [{:keys [error] entered :ns} (let [result (volatile! nil)]
                                      (cljs/eval state form (options ns) #(vreset! result %))
                                      @result)
        ns (or entered ns)]
    (when error (throw error))
    (vswap! program assoc :ns ns)
    (.push (:units @program) #js {:namespace (munge (str ns))})))

(defn- defining?
  "Whether a macro's expansion may define a name: its text names a form that does."
  [form]
  (let [{:keys [definers]} @program]
    (some #(and (symbol? %)
                (or (contains? @definers (symbol (name %)))
                    (re-find #"^(declare$|def(?!ault))" (name %))))
          (tree-seq coll? seq (drop 2 form)))))

(defn- stub!
  "Makes a macro of the document known in the editor, which does not run it: its use is nothing."
  [ns sym defining]
  (let [doubt (:doubt @program)
        macro (fn [& _] (when (and defining (not @doubt)) (vreset! doubt :new)) nil)
        home (reduce (fn [object part]
                       (or (gobject/get object part)
                           (let [inner #js {}] (gobject/set object part inner) inner)))
                     goog/global
                     (.split (munge (str (macros-of ns))) "."))]
    (gobject/set macro "cljs$lang$macro" true)
    (gobject/set home (munge (name sym)) macro)))

(defn- define-macro
  "Compiles a macro where the compiler looks for it, in the namespace of macros beside the
  program's. ClojureScript itself wants that namespace in a file of its own."
  [form ns]
  (let [sym (second form)
        macros (macros-of ns)]
    (swap! state update ::ana/namespaces
           (fn [all]
             (assoc all macros (merge (get all macros) (dissoc (get all ns) :defs) {:name macros}))))
    (let [defining (defining? form)
          before (count (:found @program))
          ast (analyse form macros)]
      (swap! state assoc-in [::ana/namespaces ns :use-macros sym] ns)
      (when defining (vswap! (:definers @program) conj sym))
      (cond
        (:editor? @program) (do (stub! ns sym defining) nil)
        ;; One that uses a function of the program: said, and not evaluated.
        (some #(= "error" (.-severity ^js %)) (drop before (:found @program))) :failed
        :else (doto (unit form macros ast) (unchecked-set "namespace" (munge (str macros))))))))

(defn- compile-form
  "Compiles a form. Gives what must be evaluated before the next one."
  [form]
  (let [{:keys [ns editor? units]} @program]
    (cond
      (contains? entering (head form)) (do (enter form ns) nil)
      (and (= 'defmacro (head form)) (symbol? (second form))) (define-macro form ns)
      :else (let [ast (analyse form ns)]
              (when-not editor? (.push units (unit form ns ast)))
              nil))))

(defn ^:export open
  "Takes a program: texts, one after the other, each with its name and how many of its first lines
  the reader does not see. For the editor nothing is given to evaluate, and an error does not end
  the compiling."
  [sources editor?]
  (reset! state @base)
  (reset! cljs/*loaded* '#{cljs.core cljs.core$macros})
  (vreset! program {:sources (vec sources)
                    :ns 'cljs.user
                    :editor? editor?
                    :units #js []
                    :found #js []
                    :problems (volatile! #{})
                    ;; Whether a macro that did not run may have defined a name: nil, :new, :told.
                    :doubt (volatile! nil)
                    :definers (volatile! #{})}))

(defn- next-form
  "The next form of the program's texts, `eof` after the last."
  []
  (let [{:keys [in sources ns]} @program]
    (if in
      (let [form (read-form in ns)]
        (vswap! program assoc :at (or (meta form) {:line (types/get-line-number in) :column 1}))
        (if (identical? eof form)
          (do (vswap! program dissoc :in) (recur))
          form))
      (if-let [^js source (first sources)]
        (do (vswap! program assoc
                    ;; The first line the reader sees is 1; those hidden before it are 0 and less.
                    :in (types/IndexingPushbackReader.
                         (types/string-push-back-reader (.-text source))
                         (- 1 (.-hidden source)) 1 true nil 0 (.-file source))
                    :file (.-file source)
                    :sources (subvec sources 1))
            (recur))
        eof))))

(defn- known-anyway
  "What an erroneous form of the editor's document defines exists for the rest of it."
  [form]
  (when-let [sym (defines form)]
    (let [ns (:ns @program)]
      (swap! state update-in [::ana/namespaces ns :defs sym] #(or % {:name (symbol (str ns) (name sym))}))
      nil)))

(defn ^:export step
  "Compiles up to the next macro of the program, which must be evaluated before the next step, or
  to the end or the first error, and then gives nothing."
  []
  (binding [env/*compiler* state
            ana/*cljs-warning-handlers* [warned]
            ana/*cljs-static-fns* true]
    (loop []
      (let [{:keys [ns editor?]} @program
            result (binding [ana/*cljs-ns* ns
                             *ns* (create-ns ns)]
                     (let [form (try (next-form) (catch :default error (report-error error) eof))]
                       (if (identical? eof form)
                         eof
                         (binding [ana/*cljs-file* (:file @program)]
                           (try
                             (compile-form form)
                             (catch :default error
                               (report-error error)
                               (if editor? (known-anyway form) eof)))))))]
        (cond
          (nil? result) (recur)
          (or (identical? eof result) (= :failed result)) nil
          :else result)))))

(defn ^:export result
  "The program compiled: its forms in order, and what is wrong with it."
  []
  #js {:units (:units @program) :problems (:found @program)})

(defn ^:export place
  "Where in the program's text a place of a form's code comes from. Lines and columns of code
  count from 0, those of the text from 1."
  [^js unit line column]
  (let [before (for [[from columns] (.-places unit)
                     [at infos] columns
                     {:keys [gline gcol]} infos
                     :when (not (pos? (compare [gline gcol] [line column])))]
                 [[gline gcol] [(inc from) (inc at)]])]
    (when (seq before)
      (let [[_ [line column]] (last (sort-by first before))]
        #js {:line line :column column}))))

;; What a name is, for hover, completion and definition

(def ^:private special-docs (special/docs))

(defn- namespaces [] (::ana/namespaces @state))

(defn- target
  "The namespace that a prefix means in the program, or nil."
  [prefix]
  (let [all (namespaces)
        {:keys [requires require-macros as-aliases]} (get all (:ns @program))
        prefix (symbol prefix)
        full (or (get requires prefix) (get require-macros prefix) (get as-aliases prefix) prefix)]
    (some #(when (or (contains? all %) (contains? all (macros-of %))) %)
          [full (symbol (str/replace (str full) #"^clojure\." "cljs."))])))

(defn- described [sym {:keys [name arglists doc file line column fn-var macro]} macro?]
  (let [lists (if (= 'quote (first arglists)) (second arglists) arglists)
        own? (= "main.cljs" file)]
    #js {:name (str sym)
         :ns (some-> name namespace (str/replace "$macros" ""))
         :arglists (when (seq lists) (into-array (map pr-str lists)))
         :doc doc
         :macro (boolean (or macro? macro))
         :function (boolean fn-var)
         :line (when own? line)
         :column (when own? column)}))

(defn- in-namespace [ns sym]
  (let [all (namespaces)
        macro (get-in all [(macros-of ns) :defs sym])
        var (get-in all [ns :defs sym])]
    (cond macro (described sym macro true)
          (and var (not (:private var))) (described sym var false))))

(defn ^:export describe
  "What is known of a name in the program compiled last."
  [text]
  (when @program
    (let [sym (symbol text)
          ns (:ns @program)
          {:keys [use-macros rename-macros uses renames defs]} (get (namespaces) ns)
          renamed (or (get rename-macros sym) (get renames sym))]
      (cond
        (namespace sym) (some-> (target (namespace sym)) (in-namespace (symbol (name sym))))
        (contains? special-docs sym)
        (let [{:keys [forms doc]} (get special-docs sym)]
          #js {:name text :arglists (into-array (map pr-str forms)) :doc doc :special true})
        renamed (in-namespace (symbol (namespace renamed)) (symbol (name renamed)))
        (get use-macros sym) (in-namespace (get use-macros sym) sym)
        (get defs sym) (described sym (get defs sym) false)
        (get uses sym) (in-namespace (get uses sym) sym)
        :else (in-namespace 'cljs.core sym)))))

(defn ^:export complete
  "The names that a prefix can become: those of the namespace before its `/`; or the document's own,
  ClojureScript's and the prefixes of the namespaces the document requires."
  [text]
  (when @program
    (let [all (namespaces)
          ns (:ns @program)
          {:keys [use-macros uses requires require-macros]} (get all ns)
          [_ prefix] (re-matches #"(.+)/.*" text)
          labelled (fn [^js item label own?]
                     (doto item (unchecked-set "label" label) (unchecked-set "own" own?)))
          publics (fn [ns before own?]
                    (for [[home macro?] [[(macros-of ns) true] [ns false]]
                          [sym {:keys [private anonymous name] :as var}] (get-in all [home :defs])
                          :when (and name (not private) (not anonymous))]
                      (labelled (described sym var macro?) (str before sym) own?)))]
      (into-array
       (if prefix
         (some-> (target prefix) (publics (str prefix "/") true))
         (concat
          (for [[sym var] (get-in all [ns :defs]) :when (not (:anonymous var))]
            (labelled (described sym var false) (str sym) true))
          (for [[sym home] (concat use-macros uses)
                :let [item (in-namespace home sym)]
                :when item]
            (labelled item (str sym) true))
          (publics 'cljs.core "" false)
          (for [[sym {:keys [doc]}] special-docs]
            #js {:label (str sym) :name (str sym) :doc doc :special true})
          (for [sym (distinct (keys (merge requires require-macros)))]
            #js {:label (str sym "/") :namespace true})))))))
