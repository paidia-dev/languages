# Four sets of numbers with the same means, the same correlation
# and the same line. Are they alike? Look at them before you trust
# a summary. The data comes with R (F. J. Anscombe, 1973).
par(mfrow = c(2, 2), mar = c(3, 3, 2, 1), las = 1, bg = "ivory")
for (i in 1:4) {
  x <- anscombe[[paste0("x", i)]]
  y <- anscombe[[paste0("y", i)]]
  fit <- lm(y ~ x)
  cat(sprintf("%d: mean %.1f and %.1f, r = %.2f, y = %.1f + %.1f x\n",
              i, mean(x), mean(y), cor(x, y), coef(fit)[1], coef(fit)[2]))
  plot(x, y, xlim = c(3, 20), ylim = c(3, 13), bty = "n", xlab = "",
       ylab = "", pch = 21, cex = 1.6, col = "white", bg = "steelblue")
  abline(fit, col = "tomato", lwd = 2)
}
