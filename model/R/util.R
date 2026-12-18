find_root <- function(start = getwd()) {
  path <- normalizePath(start, mustWork = FALSE)
  repeat {
    if (file.exists(file.path(path, "pixi.toml"))) return(path)
    parent <- dirname(path)
    if (identical(parent, path)) stop("pixi.toml not found above ", start)
    path <- parent
  }
}

load_config <- function(root = find_root()) {
  list(
    root = root,
    cfg = yaml::read_yaml(file.path(root, "model", "config", "config.yaml")),
    rules = yaml::read_yaml(file.path(root, "model", "config", "rules.yaml"))
  )
}

logistic <- function(x) 1 / (1 + exp(-x))

softmax <- function(x) {
  z <- exp(x - max(x))
  z / sum(z)
}

rgumbel <- function(n) -log(-log(stats::runif(n)))

mvn_draws <- function(n, mean, vcov_mat) {
  vcov_mat <- (vcov_mat + t(vcov_mat)) / 2
  ev <- eigen(vcov_mat, symmetric = TRUE)
  root <- ev[["vectors"]] %*% diag(sqrt(pmax(ev[["values"]], 0)), nrow = length(mean))
  z <- matrix(stats::rnorm(n * length(mean)), nrow = length(mean))
  t(mean + root %*% z)
}

shrink_rate <- function(count, n, prior, k) (count + k * prior) / (n + k)

write_json_file <- function(x, path, digits = 6) {
  dir.create(dirname(path), recursive = TRUE, showWarnings = FALSE)
  jsonlite::write_json(x, path, auto_unbox = TRUE, digits = digits, null = "null", na = "null")
}

read_json_file <- function(path) jsonlite::read_json(path, simplifyVector = TRUE)
