source_model <- function(root) {
  files <- c("util", "features", "simulator", "history", "fit", "state", "project", "synth", "validate")
  paths <- file.path(root, "model", "R", paste0(files, ".R"))
  purrr::walk(paths[file.exists(paths)], source, local = FALSE)
}
