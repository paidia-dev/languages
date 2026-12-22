# A value as JSON: a list with names as an object, one without as an array, a string or a number of
# length one as itself. For docs.R, when the package is built, and editor.R.
.json <- function(x) {
  quoted <- function(s) {
    s <- gsub("\\", "\\\\", enc2utf8(s), fixed = TRUE)
    s <- gsub("\"", "\\\"", s, fixed = TRUE)
    s <- gsub("\n", "\\n", s, fixed = TRUE)
    s <- gsub("\t", "\\t", s, fixed = TRUE)
    paste0("\"", gsub("[[:cntrl:]]", "", s), "\"")
  }
  if (is.null(x)) "null"
  else if (is.list(x)) {
    parts <- vapply(x, .json, "")
    if (is.null(names(x))) paste0("[", paste(parts, collapse = ","), "]")
    else paste0("{", paste0(quoted(names(x)), ":", parts, recycle0 = TRUE, collapse = ","), "}")
  }
  else if (length(x) != 1L) .json(as.list(x))
  else if (is.na(x)) "null"
  else if (is.character(x)) quoted(x)
  else if (is.logical(x)) if (x) "true" else "false"
  else format(x, digits = 15L)
}
