half <- function(n) {
  if (n %% 2 != 0) stop("not an even number: ", n)
  n / 2
}

half(10)

# A warning is told, and the program goes on.
as.numeric(c("1", "two", "3"))

# tryCatch() handles an error.
tryCatch(half(7), error = function(e) conditionMessage(e))

# This one nothing handles: it ends the program.
half(3)
half(4)
