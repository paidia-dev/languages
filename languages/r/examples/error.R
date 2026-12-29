# Three prices from a web page. as.numeric() reads 12.50, but what
# does it make of 9,90? A warning is told, and the program goes on.
prices <- as.numeric(c("12.50", "9,90", "4.00"))
prices

total <- function(x) {
  if (anyNA(x)) stop("no number at place ", which(is.na(x)))
  sum(x)
}

# tryCatch() handles an error.
tryCatch(total(prices), error = function(e) conditionMessage(e))

# This one nothing handles: it ends the program.
total(prices)
total(c(12.5, 9.9, 4))
