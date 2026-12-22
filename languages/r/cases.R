# Writes the programs that native.check.ts compares: the examples of each help page of R's own packages, and
# R's own tests.
#
#   Rscript cases.R <R's source> <out-dir> <package>…
arguments <- commandArgs(TRUE)
tests <- file.path(arguments[1L], "tests")
out <- arguments[2L]

for (package in arguments[-(1:2)]) {
  dir.create(file.path(out, package), recursive = TRUE)
  pages <- tools::Rd_db(package)
  for (page in names(pages)) {
    file <- file.path(out, package, sub("[Rr]d$", "R", basename(page)))
    # Writes nothing for a page without examples.
    tools::Rd2ex(pages[[page]], file, commentDonttest = FALSE)
    if (file.exists(file)) {
      start <- if (!paste0("package:", package) %in% search()) paste0("library(", package, ")")
      # With the seed that `R CMD check' gives them.
      writeLines(c(start, "set.seed(1)", readLines(file, encoding = "UTF-8")), file, useBytes = TRUE)
    }
  }
}

# Those of its list `test-src' (tests/Makefile.common) and the like that need no other file or program.
names <- c(
  "any-all", "arith", "arith-true", "array-subset", "classes-methods", "complex", "conditions", "d-p-q-r-tests",
  "d-p-q-r-tst-2", "datasets", "datetime", "datetime2", "datetime3", "datetime4", "datetime5", "demos", "eval-etc",
  "eval-etc-2", "eval-fns", "iconv", "iec60559", "lapack", "lm-tests", "method-dispatch", "ok-errors", "p-qbeta-strict-tst",
  "p-r-random-tests", "PCRE", "primitives", "print-tests", "r-strict-tst", "reg-BLAS", "reg-encodings", "reg-examples1",
  "reg-examples2", "reg-examples3", "reg-IO", "reg-IO2", "reg-S4", "reg-S4-examples", "reg-tests-1a", "reg-tests-1b",
  "reg-tests-1c", "reg-tests-1d", "reg-tests-1e", "reg-tests-2", "reg-tests-3", "simple-true", "structure", "timezone",
  "utf8", "utf8-regex"
)
dir.create(file.path(out, "tests"))
file.copy(file.path(tests, paste0(names, ".R")), file.path(out, "tests"))
