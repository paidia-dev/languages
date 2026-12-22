# The lines of the input, and the arguments after the program's name.
lines <- readLines(file("stdin"), warn = FALSE)
arguments <- commandArgs(trailingOnly = TRUE)

cat("Lines:", length(lines), "\n")
for (line in lines) cat(rev(strsplit(line, "")[[1]]), "\n", sep = "")
cat("Arguments:", if (length(arguments) > 0) arguments else "none", "\n")
