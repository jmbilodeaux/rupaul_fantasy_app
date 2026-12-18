suppressPackageStartupMessages({
  library(dplyr)
  library(purrr)
  library(tidyr)
  library(stringr)
  library(tibble)
})
root <- (\() {
  args <- commandArgs(trailingOnly = FALSE)
  file_arg <- sub("^--file=", "", args[grepl("^--file=", args)])
  if (length(file_arg)) normalizePath(file.path(dirname(file_arg), "..")) else getwd()
})()
source(file.path(root, "model", "R", "load_all.R"))
source_model(root)

parse_args <- function(args) {
  keys <- which(str_starts(args, "--"))
  stats::setNames(map(keys, \(i) if (i < length(args) && !str_starts(args[i + 1], "--")) args[i + 1] else TRUE), str_remove(args[keys], "^--"))
}
opts <- parse_args(commandArgs(trailingOnly = TRUE))

conf <- load_config(root)
cfg <- conf[["cfg"]]
rules <- conf[["rules"]]
n_sims <- as.integer(opts[["n-sims"]] %||% Sys.getenv("N_SIMS", cfg[["projection"]][["n_sims"]]))
seed <- as.integer(opts[["seed"]] %||% cfg[["projection"]][["seed"]])
workers <- as.integer(opts[["workers"]] %||% 1L)
out_path <- opts[["output"]] %||% file.path(root, cfg[["paths"]][["projections"]])
fit_dir <- opts[["fit-dir"]] %||% file.path(root, cfg[["paths"]][["fit_dir"]])

bundle <- tryCatch(
  if (!is.null(opts[["input"]])) read_bundle(opts[["input"]]) else fetch_bundle(cfg),
  error = \(e) {
    message("ERROR: could not load season state (", conditionMessage(e), "); existing projections left untouched")
    quit(status = 1L)
  }
)
if (!is.null(opts[["save-snapshot"]])) write_bundle(bundle, opts[["save-snapshot"]])
t0 <- Sys.time()
proj <- run_projection(bundle, cfg, rules, fit_dir, n_sims, seed, workers)
write_projection(proj, out_path)
message("wrote ", out_path, " (", round(file.size(out_path) / 1024), " KB, n_sims=", n_sims, ", ",
        round(as.numeric(difftime(Sys.time(), t0, units = "secs")), 1), " s)")
