# Berkeley's six largest departments, 1973: 45 of 100 men are admitted,
# and 30 of 100 women. Is that unfair? Ask each one. The data comes with R.
admitted <- UCBAdmissions["Admitted", , ]
applied <- colSums(UCBAdmissions)
round(100 * rowSums(admitted) / rowSums(applied))

# In four of the six departments, women do better than men …
round(100 * admitted / applied)

# … but they apply where hardly anybody is taken (Simpson's paradox).
par(mar = c(4, 4, 3, 1), las = 1, bg = "ivory")
barplot(applied, beside = TRUE, border = NA, col = c("steelblue", "orange"),
        legend.text = TRUE, args.legend = list(bty = "n", border = NA),
        main = "Who applied where", xlab = "Department")
