greet <- function(who, loud = FALSE) {
  text <- as.character(glue("Hello, {who}!"))
  if (loud) toupper(text) else text
}

vowels <- function(x) .Call(C_vowels, as.character(x))

answer <- function() .Call(C_answer)
