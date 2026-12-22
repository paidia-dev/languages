# Writes what hover and completion show of a package from R's own help pages, when the package is built
# (modules/languages/_r/), as docs/<package>.json:
#
#   Rscript docs.R <json.R> <out-dir> <library> <package>…
#
#   { "topics": [{ "title", "about", "arguments": { <name>: <text> } }],
#     "names": { <name>: [<topic>, <usage>] } }        texts in Markdown, usages in R
arguments <- commandArgs(TRUE)
source(arguments[1L])
out <- arguments[2L]
library <- arguments[3L]
dir.create(out, showWarnings = FALSE, recursive = TRUE)

tag <- function(x) if (is.null(attr(x, "Rd_tag"))) "" else attr(x, "Rd_tag")

# The text of a piece of a help page.
text <- function(x, code = FALSE) {
  if (is.character(x)) return(paste(x, collapse = ""))
  all <- function(y = x, code. = code) paste(vapply(y, text, "", code = code.), collapse = "")
  item <- function(y) sub("^\\s+", "", all(y))
  tick <- function(s) if (code || !nzchar(trimws(s))) s else if (grepl("`", s, fixed = TRUE)) paste("``", s, "``") else paste0("`", s, "`")
  switch(tag(x),
    "\\code" = , "\\command" = , "\\option" = , "\\kbd" = , "\\samp" = , "\\verb" = , "\\env" = ,
    "\\file" = , "\\pkg" = tick(all(code. = TRUE)),
    "\\emph" = , "\\var" = if (code) all() else paste0("*", trimws(all()), "*"),
    "\\strong" = , "\\bold" = , "\\dfn" = if (code) all() else paste0("**", trimws(all()), "**"),
    "\\eqn" = , "\\deqn" = {
      ascii <- if (length(x) > 1L) all(x[[2L]]) else all(x[[1L]])
      tick(trimws(gsub("\\s+", " ", ascii)))
    },
    "\\sQuote" = paste0("\u2018", all(), "\u2019"),
    "\\dQuote" = paste0("\u201c", all(), "\u201d"),
    "\\R" = "R", "\\dots" = , "\\ldots" = "...",
    "\\href" = all(x[[2L]]),
    "\\itemize" = , "\\enumerate" = {
      parts <- split(seq_along(x), cumsum(vapply(x, tag, "") == "\\item"))
      parts <- parts[names(parts) != "0"]
      paste0("\n\n", paste0("- ", vapply(parts, function(p)
        gsub("\\s+", " ", trimws(all(x[p[-1L]]))), ""), collapse = "\n"), "\n\n")
    },
    "\\describe" = paste0("\n\n", paste(vapply(x[vapply(x, tag, "") == "\\item"], function(p)
      paste0("- ", trimws(all(p[[1L]])), " ", gsub("\\s+", " ", trimws(all(p[[2L]])))), ""), collapse = "\n"), "\n\n"),
    "\\preformatted" = paste0("\n\n```\n", trimws(all(code. = TRUE), "right"), "\n```\n\n"),
    # What only the printed manuals and web pages have.
    "\\tabular" = , "\\figure" = , "\\out" = , "\\if" = , "COMMENT" = ,
    # A macro's definition, which stands before what it gives.
    "USERMACRO" = "",
    "\\ifelse" = all(x[[3L]]),
    all())
}
# Paragraphs without the source's line breaks, at most `most' characters of them.
paragraphs <- function(x, most) {
  s <- strsplit(trimws(text(x)), "\n[ \t]*\n+")[[1L]]
  flat <- !startsWith(s, "```") & !startsWith(s, "- ")
  s[flat] <- trimws(gsub("\\s+", " ", s[flat]))
  s <- s[nzchar(s)]
  if (length(s) == 0L) return("")
  keep <- cumsum(nchar(s)) <= most
  keep[1L] <- TRUE
  s <- paste(s[keep], collapse = "\n\n")
  if (nchar(s) > 2L * most) paste0(sub("\\s+\\S*$", "", substr(s, 1L, 2L * most)), " ...") else s
}

# The usage of a page in pieces: one for each function, method or data set that it shows.
usages <- function(x) {
  code <- function(y) switch(tag(y),
    "\\method" = , "\\S3method" = paste0(text(y[[1L]]), "\001", text(y[[2L]])),
    "\\S4method" = paste0(text(y[[1L]]), "\002", text(y[[2L]])),
    "COMMENT" = "", text(y, TRUE))
  whole <- paste(vapply(x, code, ""), collapse = "")
  whole <- gsub("%", "\003", whole, fixed = TRUE)
  marked <- gsub("\001", ".S3.", gsub("\002([^(]*)", ".S4.", whole), fixed = TRUE)
  exprs <- tryCatch(parse(text = gsub("\003", "%", marked), keep.source = TRUE), error = function(e) NULL)
  if (is.null(exprs)) return(list(list(names = character(), text = trimws(gsub("[\001\002]", ".", whole)))))
  lapply(seq_along(exprs), function(i) {
    e <- exprs[[i]]
    source <- paste(as.character(attr(exprs, "srcref")[[i]]), collapse = "\n")
    target <- e
    while (is.call(target) && is.name(target[[1L]]) && as.character(target[[1L]]) %in% c("<-", "=")) target <- target[[2L]]
    name <- if (is.call(target)) as.character(target[[1L]])[1L] else as.character(target)[1L]
    method <- grepl(".S3.", name, fixed = TRUE)
    generic <- sub("[.]S[34][.].*$", "", name)
    note <- if (method) {
      class <- sub("^.*[.]S3[.]", "", name)
      if (class == "default") "# the default method\n" else paste0("# for class ", class, "\n")
    } else ""
    source <- sub("[.]S3[.][[:alnum:]._]+", "", source)
    list(names = c(generic, if (method) sub(".S3.", ".", name, fixed = TRUE)),
         text = paste0(note, sub("[.]S4[.]", "", source)))
  })
}

for (package in arguments[-(1:3)]) {
  pages <- tools::Rd_db(package, lib.loc = library)
  topics <- list()
  names <- list()
  for (page in pages) {
    tags <- vapply(page, tag, "")
    if (any(tags == "\\keyword" & vapply(page, function(p) identical(trimws(text(p)), "internal"), NA))) next
    section <- function(t) if (any(tags == t)) page[[which(tags == t)[1L]]]
    shown <- if (!is.null(section("\\usage"))) usages(section("\\usage")) else list()
    parameters <- section("\\arguments")
    parameters <- parameters[vapply(parameters, tag, "") == "\\item"]
    described <- list()
    for (p in parameters)
      for (name in trimws(strsplit(text(p[[1L]], TRUE), ",", fixed = TRUE)[[1L]]))
        described[[name]] <- paragraphs(p[[2L]], 200L)
    topic <- list(
      title = gsub("\\s+", " ", trimws(text(section("\\title")))),
      about = paragraphs(section("\\description"), 500L)
    )
    if (length(described)) topic$arguments <- described
    topics <- c(topics, list(topic))
    for (alias in page[tags == "\\alias"]) {
      name <- trimws(text(alias))
      own <- Filter(function(u) name %in% u$names, shown)
      if (length(own) == 0L && length(shown) <= 3L) own <- shown
      if (!is.null(names[[name]]) || grepl("(-class|-method|-package)$|,", name)) next
      names[[name]] <- list(length(topics) - 1L, paste(unique(vapply(own, `[[`, "", "text")), collapse = "\n"))
    }
  }
  writeLines(.json(list(topics = topics, names = names)), file.path(out, paste0(package, ".json")), useBytes = TRUE)
}
