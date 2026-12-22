# What a page adds to R's own start (etc/Rprofile.site). Every other option is as Rscript has it.
local({
  devices <- 0
  options(
    # Functions print as they are written, as at R's console.
    keep.source = TRUE,
    # A plot is a page of an SVG file, which run.ts shows (plots.ts). A device's own arguments are for
    # `dev.new(width = 9, height = 4)`; sizes are R's own, and as in config.json.
    device = function(width = 7, height = 7, pointsize = 12, family = "sans", bg = "white") {
      devices <<- devices + 1
      grDevices::svg(sprintf("/plots/%d-%%d.svg", devices), width, height, pointsize, onefile = FALSE, family, bg)
    },
    bitmapType = "cairo",
    # Help pages go to the output.
    pager = function(files, header, title, delete.file) {
      for (i in seq_along(files)) {
        if (nzchar(header[i])) cat(header[i], "\n\n", sep = "")
        writeLines(gsub("_\b", "", readLines(files[i])))
        cat("\n")
      }
      if (delete.file) unlink(files)
    }
  )
})
if (nzchar(Sys.getenv("PLAYGROUND_EDITOR")))
  for (file in c("json.R", "editor.R")) sys.source(file.path(R.home("etc"), file), .GlobalEnv)
