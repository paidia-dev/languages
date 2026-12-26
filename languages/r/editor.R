# What the editor's worker asks of R (lsp.ts, tree.ts), about a text that is parsed and never run. Each
# function takes strings and gives JSON (json.R). Their names begin with a dot, so completion leaves them out.

# Loads and attaches packages of the site's, by their names a line each, as `library()' would.
.attach <- function(names) {
  for (name in strsplit(names, "\n", fixed = TRUE)[[1L]])
    try(suppressWarnings(suppressMessages(
      library(name, character.only = TRUE, quietly = TRUE)
    )), silent = TRUE)
  .json(.packages())
}

# The source file of a text, with the data that R's parser leaves in it: up to the error, if there is one.
.parse <- function(text) {
  file <- srcfilecopy("<text>", strsplit(paste0(text, "\n"), "\n", fixed = TRUE)[[1L]])
  file$error <- tryCatch({
    parse(text = text, srcfile = file, keep.source = TRUE)
    NULL
  }, error = conditionMessage)
  file
}

# R's own reading of the text: its first syntax error, else the functions it calls and R does not know.
# `beside' has the names, a line each, that the files it sources may define.
.check <- function(text, beside) {
  file <- .parse(text)
  if (!is.null(file$error)) return(.json(list(error = file$error)))
  data <- getParseData(file, includeText = TRUE)
  if (is.null(data)) return("{}")
  data <- data[data$terminal, ]
  calls <- which(data$token == "SYMBOL_FUNCTION_CALL")
  # `x$f()' and `p::f()' say where the function is.
  before <- c("", data$token)[calls]
  calls <- calls[!before %in% c("'$'", "'@'", "NS_GET", "NS_GET_INT")]
  bare <- function(name) gsub("^[`'\"]|[`'\"]$", "", name)
  # A name that the text uses in any other way may be one that it defines.
  own <- c(bare(data$text[data$token %in% c("SYMBOL", "SYMBOL_FORMALS", "STR_CONST")]),
    strsplit(beside, "\n", fixed = TRUE)[[1L]])
  names <- bare(data$text[calls])
  known <- names %in% own | vapply(names, exists, NA, envir = globalenv(), mode = "function")
  .json(list(unknown = lapply(calls[!known], function(i)
    list(name = bare(data$text[i]), line = data$line1[i], column = data$col1[i], end = data$col2[i]))))
}

# What R completes at the end of `line', the text before the cursor: each as R writes it.
.complete <- function(line) {
  utils::rc.settings(files = FALSE, ipck = TRUE)
  utils:::.assignLinebuffer(line)
  utils:::.assignEnd(nchar(line, "bytes"))
  token <- utils:::.guessTokenFromLine()
  utils:::.completeToken()
  found <- utils:::.retrieveCompletions()
  # Its marks for what follows: `na.rm = ', `base::'.
  name <- sub("(::|\\$|@| ?= ?|\\()$", "", found)
  kind <- function(name, full) {
    if (grepl("=\\s*$", full)) return("argument")
    if (grepl("::$", full)) return("package")
    value <- tryCatch(eval(str2lang(name), globalenv()), error = function(e) NULL)
    if (is.function(value)) "function" else if (is.null(value)) "name" else class(value)[1L]
  }
  # Only names and paths of names (`iris$Species') are looked at.
  simple <- grepl("^[[:alnum:]._]+(:::?[[:alnum:]._]+)?([$@][[:alnum:]._]+)?$", name)
  if (length(found) > 400L) simple <- FALSE
  .json(list(token = token, items = Map(function(full, name, simple)
    list(full = full, kind = if (simple) kind(name, full) else "name"),
    found, name, simple, USE.NAMES = FALSE)))
}

# The arguments of a function that R knows, as `args()' shows them.
.signature <- function(name) {
  value <- tryCatch(eval(str2lang(name), globalenv()), error = function(e) NULL)
  if (!is.function(value)) return("null")
  shown <- args(value)
  if (is.null(shown)) return("null")
  given <- formals(shown)
  .json(list(parameters = as.list(vapply(seq_along(given), function(i) {
    # An argument with no default holds the empty name.
    if (identical(given[[i]], quote(expr = ))) names(given)[i]
    else paste(names(given)[i], "=", paste(deparse(given[[i]], 60L), collapse = " "))
  }, ""))))
}

# The text as R has it: calls, each with its arguments, down to names and constants.
.tree <- function(text) {
  file <- .parse(text)
  if (!is.null(file$error)) return(.json(list(error = file$error)))
  data <- getParseData(file, includeText = TRUE)
  if (is.null(data)) return(.json(list(tree = list())))
  data <- data[data$token != "COMMENT", ]
  children <- split(seq_len(nrow(data)), factor(abs(data$parent), unique(abs(data$parent))))
  kids <- function(i) children[[as.character(data$id[i])]]
  node <- function(i, name = NULL) {
    below <- kids(i)
    # An expression that holds only one thing is that thing.
    while (length(below) == 1L && !is.null(kids(below))) { i <- below; below <- kids(i) }
    at <- list(data$line1[i], data$col1[i], data$line2[i], data$col2[i])
    prefix <- if (is.null(name)) "" else paste(name, "= ")
    if (length(below) <= 1L) return(list(label = paste0(prefix, data$text[i]), at = at))
    token <- data$token[below]
    inner <- !data$terminal[below]
    if (inner[1L] && token[2L] %in% c("'('", "'['", "LBB")) {
      # A call or an index: what is called, then its arguments.
      called <- below[1L]
      rest <- below[-1L]
      label <- paste0(data$text[called], switch(token[2L], "'('" = "()", "'['" = "[]", "[[]]"))
      if (nchar(label) > 40L || grepl("\n", label)) {
        label <- switch(token[2L], "'('" = "()", "'['" = "[]", "[[]]")
        rest <- below
      }
      arguments <- list()
      pending <- NULL
      for (j in rest) {
        if (data$token[j] %in% c("SYMBOL_SUB", "STR_CONST") && !is.na(match(j + 0L, rest)) &&
            any(data$token[rest[rest > j]][1L] == "EQ_SUB", na.rm = TRUE)) pending <- data$text[j]
        else if (!data$terminal[j]) {
          arguments <- c(arguments, list(node(j, pending)))
          pending <- NULL
        }
      }
      return(list(label = paste0(prefix, label), at = at, children = arguments))
    }
    if (token[1L] == "FUNCTION" || token[1L] == "'\\\\'") {
      formals <- data$text[below][token == "SYMBOL_FORMALS"]
      return(list(
        label = paste0(prefix, "function(", paste(formals, collapse = ", "), ")"), at = at,
        children = lapply(below[inner], node)
      ))
    }
    named <- token %in% c("SYMBOL", "SLOT", "SYMBOL_PACKAGE", "SYMBOL_FUNCTION_CALL")
    label <- paste(data$text[below][!inner & !named], collapse = " ")
    list(label = paste0(prefix, label), at = at, children = lapply(below[inner | named], node))
  }
  .json(list(tree = lapply(which(data$parent == 0L), node)))
}
