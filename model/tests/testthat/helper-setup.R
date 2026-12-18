suppressPackageStartupMessages({
  library(dplyr)
  library(purrr)
  library(tidyr)
  library(stringr)
  library(tibble)
  library(readr)
})
test_root <- find_root_for_tests <- (\() {
  path <- normalizePath(getwd())
  repeat {
    if (file.exists(file.path(path, "pixi.toml"))) return(path)
    parent <- dirname(path)
    if (identical(parent, path)) stop("pixi.toml not found")
    path <- parent
  }
})()
source(file.path(test_root, "model", "R", "load_all.R"))
source_model(test_root)
test_conf <- load_config(test_root)
test_rules <- test_conf[["rules"]]
test_cfg <- test_conf[["cfg"]]

run_project_cli <- function(input, output, n_sims, seed = 11, extra = character()) {
  rscript <- file.path(R.home("bin"), "Rscript")
  status <- system2(
    rscript,
    c(file.path(test_root, "model", "project.R"), "--input", input, "--output", output,
      "--n-sims", n_sims, "--seed", seed, extra),
    stdout = FALSE, stderr = FALSE
  )
  status
}

independent_place_probs <- function(totals) {
  n_sims <- nrow(totals)
  n_p <- ncol(totals)
  acc <- matrix(0, nrow = n_p, ncol = 3)
  purrr::walk(seq_len(n_sims), \(i) {
    v <- totals[i, ]
    ord <- sort(unique(v), decreasing = TRUE)
    pos <- 1L
    purrr::walk(ord, \(val) {
      who <- which(v == val)
      slots <- pos:(pos + length(who) - 1L)
      purrr::walk(intersect(slots, 1:3), \(k) acc[who, k] <<- acc[who, k] + 1 / length(who))
      pos <<- pos + length(who)
    })
  })
  acc / n_sims
}
