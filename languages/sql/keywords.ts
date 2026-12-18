/** SQLite's keywords, type names and functions, for completion. */

/** https://sqlite.org/lang_keywords.html */
export const KEYWORDS =
  `ABORT ACTION ADD AFTER ALL ALTER ALWAYS ANALYZE AND AS ASC ATTACH AUTOINCREMENT BEFORE BEGIN
BETWEEN BY CASCADE CASE CAST CHECK COLLATE COLUMN COMMIT CONFLICT CONSTRAINT CREATE CROSS CURRENT
CURRENT_DATE CURRENT_TIME CURRENT_TIMESTAMP DATABASE DEFAULT DEFERRABLE DEFERRED DELETE DESC DETACH
DISTINCT DO DROP EACH ELSE END ESCAPE EXCEPT EXCLUDE EXCLUSIVE EXISTS EXPLAIN FAIL FILTER FIRST
FOLLOWING FOR FOREIGN FROM FULL GENERATED GLOB GROUP GROUPS HAVING IF IGNORE IMMEDIATE IN INDEX
INDEXED INITIALLY INNER INSERT INSTEAD INTERSECT INTO IS ISNULL JOIN KEY LAST LEFT LIKE LIMIT MATCH
MATERIALIZED NATURAL NO NOT NOTHING NOTNULL NULL NULLS OF OFFSET ON OR ORDER OTHERS OUTER OVER
PARTITION PLAN PRAGMA PRECEDING PRIMARY QUERY RAISE RANGE RECURSIVE REFERENCES REGEXP REINDEX
RELEASE RENAME REPLACE RESTRICT RETURNING RIGHT ROLLBACK ROW ROWS SAVEPOINT SELECT SET TABLE TEMP
TEMPORARY THEN TIES TO TRANSACTION TRIGGER UNBOUNDED UNION UNIQUE UPDATE USING VACUUM VALUES VIEW
VIRTUAL WHEN WHERE WINDOW WITH WITHOUT`.split(/\s+/);

/** The storage classes and the common declared types. */
export const TYPES = [
  "INTEGER",
  "TEXT",
  "REAL",
  "BLOB",
  "NUMERIC",
  "ANY",
  "BOOLEAN",
  "DATE",
  "DATETIME",
  "VARCHAR",
  "STRICT",
];

/** Name and signature, as https://sqlite.org/lang_corefunc.html and its neighbours give them. */
export const FUNCTIONS: [string, string][] = [
  ["abs", "abs(X)"],
  ["avg", "avg(X)"],
  ["changes", "changes()"],
  ["char", "char(X1, X2, …)"],
  ["coalesce", "coalesce(X, Y, …)"],
  ["count", "count(X) or count(*)"],
  ["date", "date(time-value, modifier, …)"],
  ["datetime", "datetime(time-value, modifier, …)"],
  ["format", "format(FORMAT, …)"],
  ["glob", "glob(PATTERN, X)"],
  ["group_concat", "group_concat(X, SEPARATOR)"],
  ["hex", "hex(X)"],
  ["ifnull", "ifnull(X, Y)"],
  ["iif", "iif(X, Y, Z)"],
  ["instr", "instr(X, Y)"],
  ["json", "json(X)"],
  ["json_array", "json_array(X1, X2, …)"],
  ["json_array_length", "json_array_length(X, PATH)"],
  ["json_each", "json_each(X, PATH)"],
  ["json_extract", "json_extract(X, PATH, …)"],
  ["json_group_array", "json_group_array(X)"],
  ["json_group_object", "json_group_object(NAME, VALUE)"],
  ["json_insert", "json_insert(X, PATH, VALUE, …)"],
  ["json_object", "json_object(LABEL1, VALUE1, …)"],
  ["json_patch", "json_patch(T, P)"],
  ["json_quote", "json_quote(X)"],
  ["json_remove", "json_remove(X, PATH, …)"],
  ["json_replace", "json_replace(X, PATH, VALUE, …)"],
  ["json_set", "json_set(X, PATH, VALUE, …)"],
  ["json_tree", "json_tree(X, PATH)"],
  ["json_type", "json_type(X, PATH)"],
  ["json_valid", "json_valid(X)"],
  ["julianday", "julianday(time-value, modifier, …)"],
  ["last_insert_rowid", "last_insert_rowid()"],
  ["length", "length(X)"],
  ["like", "like(PATTERN, X)"],
  ["lower", "lower(X)"],
  ["ltrim", "ltrim(X, Y)"],
  ["max", "max(X, Y, …) or max(X)"],
  ["min", "min(X, Y, …) or min(X)"],
  ["nullif", "nullif(X, Y)"],
  ["octet_length", "octet_length(X)"],
  ["printf", "printf(FORMAT, …)"],
  ["quote", "quote(X)"],
  ["random", "random()"],
  ["randomblob", "randomblob(N)"],
  ["replace", "replace(X, Y, Z)"],
  ["round", "round(X, Y)"],
  ["rtrim", "rtrim(X, Y)"],
  ["sign", "sign(X)"],
  ["strftime", "strftime(FORMAT, time-value, modifier, …)"],
  ["string_agg", "string_agg(X, SEPARATOR)"],
  ["substr", "substr(X, Y, Z)"],
  ["sum", "sum(X)"],
  ["time", "time(time-value, modifier, …)"],
  ["total", "total(X)"],
  ["total_changes", "total_changes()"],
  ["trim", "trim(X, Y)"],
  ["typeof", "typeof(X)"],
  ["unhex", "unhex(X, Y)"],
  ["unicode", "unicode(X)"],
  ["unixepoch", "unixepoch(time-value, modifier, …)"],
  ["upper", "upper(X)"],
  ["zeroblob", "zeroblob(N)"],
  // Window functions
  ["row_number", "row_number()"],
  ["rank", "rank()"],
  ["dense_rank", "dense_rank()"],
  ["percent_rank", "percent_rank()"],
  ["cume_dist", "cume_dist()"],
  ["ntile", "ntile(N)"],
  ["lag", "lag(expr, offset, default)"],
  ["lead", "lead(expr, offset, default)"],
  ["first_value", "first_value(expr)"],
  ["last_value", "last_value(expr)"],
  ["nth_value", "nth_value(expr, N)"],
  // Math
  ["ceil", "ceil(X)"],
  ["floor", "floor(X)"],
  ["trunc", "trunc(X)"],
  ["sqrt", "sqrt(X)"],
  ["pow", "pow(X, Y)"],
  ["mod", "mod(X, Y)"],
  ["exp", "exp(X)"],
  ["ln", "ln(X)"],
  ["log", "log(B, X) or log(X)"],
  ["log2", "log2(X)"],
  ["log10", "log10(X)"],
  ["pi", "pi()"],
  ["sin", "sin(X)"],
  ["cos", "cos(X)"],
  ["tan", "tan(X)"],
  ["degrees", "degrees(X)"],
  ["radians", "radians(X)"],
  // Percentiles
  ["median", "median(X)"],
  ["percentile", "percentile(Y, P)"],
  ["percentile_cont", "percentile_cont(Y, P)"],
  ["percentile_disc", "percentile_disc(Y, P)"],
  // Full-text search: the module and its functions (https://sqlite.org/fts5.html)
  ["fts5", "CREATE VIRTUAL TABLE t USING fts5(column, …)"],
  ["bm25", "bm25(T, weight, …)"],
  ["highlight", "highlight(T, column, open, close)"],
  ["snippet", "snippet(T, column, open, close, ellipsis, tokens)"],
  // R-tree, the spatial index (https://sqlite.org/rtree.html)
  ["rtree", "CREATE VIRTUAL TABLE t USING rtree(id, min1, max1, …)"],
];
