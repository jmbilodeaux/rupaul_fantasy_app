placement_features <- c("win_rate", "bottom_rate")

prepare_fit_data <- function(history, rules) {
  shrink <- rules[["feature_shrink"]]
  build_features(history[["rows"]], shrink) |>
    dplyr::group_by(season, episode) |>
    dplyr::filter(dplyr::n() >= 3) |>
    dplyr::ungroup() |>
    dplyr::mutate(
      placement_f = factor(placement, levels = unlist(rules[["placement_levels"]]), ordered = TRUE),
      tier = as.integer(placement_f)
    )
}

fit_clmm <- function(fd) {
  fml <- stats::reformulate(c(placement_features, "(1 | queen_id)"), response = "placement_f")
  fit <- ordinal::clmm(fml, data = fd, Hess = TRUE, link = "logit")
  cf <- stats::coef(fit)
  vc <- tryCatch(
    stats::vcov(fit),
    error = \(e) stats::vcov(ordinal::clm(stats::reformulate(placement_features, response = "placement_f"), data = fd))
  )
  beta <- cf[placement_features]
  list(
    type = "clmm", features = placement_features, beta = as.list(beta),
    sigma_u = sqrt(as.numeric(ordinal::VarCorr(fit)[[1]])),
    thresholds = as.list(cf[setdiff(names(cf), placement_features)]),
    vcov = vc[placement_features, placement_features, drop = FALSE],
    noise = "logistic", n_rows = nrow(fd), log_lik = as.numeric(stats::logLik(fit))
  )
}

pl_groups <- function(fd) {
  fd |>
    dplyr::group_split(season, episode) |>
    purrr::map(\(g) list(x = as.matrix(g[placement_features]), tier = g[["tier"]]))
}

pl_negloglik <- function(beta, groups, ridge) {
  ll <- purrr::map_dbl(groups, \(g) {
    eta <- as.vector(g[["x"]] %*% beta)
    o <- order(g[["tier"]])
    runs <- rle(g[["tier"]][o])[["lengths"]]
    cs <- cumsum(exp(eta[o]))
    denom <- rep(cs[cumsum(runs)], runs)
    sum(eta[o] - log(denom))
  })
  -sum(ll) + ridge * sum(beta^2)
}

fit_pl <- function(fd, ridge = 1e-3) {
  groups <- pl_groups(fd)
  start <- stats::setNames(rep(0, length(placement_features)), placement_features)
  opt <- stats::optim(start, pl_negloglik, groups = groups, ridge = ridge, method = "BFGS", hessian = TRUE)
  list(
    type = "pl", features = placement_features, beta = as.list(opt[["par"]]), sigma_u = 0,
    thresholds = list(), vcov = solve(opt[["hessian"]]), noise = "gumbel",
    n_rows = nrow(fd), log_lik = -opt[["value"]]
  )
}

row_eta <- function(fd, fit) {
  purrr::reduce(
    purrr::map(fit[["features"]], \(nm) fit[["beta"]][[nm]] * fd[[nm]]),
    `+`
  )
}

fit_lipsync <- function(fd, fit) {
  d <- fd |>
    dplyr::mutate(eta = row_eta(fd, fit)) |>
    dplyr::filter(placement %in% c("BTM2", "ELIM")) |>
    dplyr::group_by(season, episode) |>
    dplyr::filter(sum(placement == "ELIM") == 1, sum(placement == "BTM2") == 1) |>
    dplyr::summarise(
      d_ls = ls_rate[placement == "BTM2"] - ls_rate[placement == "ELIM"],
      d_track = track[placement == "BTM2"] - track[placement == "ELIM"],
      d_eta = eta[placement == "BTM2"] - eta[placement == "ELIM"],
      .groups = "drop"
    ) |>
    dplyr::mutate(flip = dplyr::row_number() %% 2 == 0) |>
    dplyr::mutate(
      y = as.integer(!flip),
      dplyr::across(c(d_ls, d_track, d_eta), \(v) dplyr::if_else(flip, -v, v))
    )
  m <- stats::glm(y ~ 0 + d_ls + d_track + d_eta, data = d, family = stats::binomial())
  cf <- stats::coef(m)
  list(
    coef = list(ls_rate = cf[["d_ls"]], track = cf[["d_track"]], eta = cf[["d_eta"]]),
    vcov = stats::vcov(m), n_pairs = nrow(d)
  )
}

fit_mini <- function(fd, fit) {
  d <- fd |> dplyr::mutate(eta = row_eta(fd, fit))
  groups <- d |>
    dplyr::group_split(season, episode) |>
    purrr::keep(\(g) any(g[["mini_win"]] == 1)) |>
    purrr::map(\(g) list(eta = g[["eta"]], win = g[["mini_win"]] == 1))
  nll <- function(gamma) {
    -sum(purrr::map_dbl(groups, \(g) sum(gamma * g[["eta"]][g[["win"]]]) -
      sum(g[["win"]]) * log(sum(exp(gamma * g[["eta"]])))))
  }
  opt <- stats::optim(0, nll, method = "BFGS", hessian = TRUE)
  per_ep <- purrr::map_dbl(groups, \(g) sum(g[["win"]]))
  list(
    gamma = opt[["par"]][1], var = 1 / opt[["hessian"]][1, 1],
    lambda = mean(per_ep), n_episodes = length(groups)
  )
}

end_of_season_features <- function(rows, shrink) {
  rows |>
    dplyr::group_by(season, queen_id) |>
    dplyr::summarise(
      wins = sum(placement == "WIN"), bottoms = sum(placement %in% c("LOW", "BTM2", "ELIM")),
      n = dplyr::n(), .groups = "drop"
    ) |>
    dplyr::mutate(
      win_rate = shrink_rate(wins, n, shrink[["prior_win"]], shrink[["k"]]),
      bottom_rate = shrink_rate(bottoms, n, shrink[["prior_bottom"]], shrink[["k"]])
    )
}

fit_finale <- function(history, fit, rules) {
  eos <- end_of_season_features(history[["rows"]], rules[["feature_shrink"]]) |>
    dplyr::mutate(eta = row_eta(dplyr::pick(dplyr::everything()), fit))
  groups <- history[["finales"]] |>
    dplyr::inner_join(eos, by = c("season", "queen_id")) |>
    dplyr::group_split(season) |>
    purrr::keep(\(g) nrow(g) >= 2 && sum(g[["is_winner"]]) == 1) |>
    purrr::map(\(g) list(x = cbind(g[["eta"]], g[["win_rate"]]), win = g[["is_winner"]]))
  all_x <- do.call(rbind, purrr::map(groups, "x"))
  sds <- purrr::map_dbl(seq_len(ncol(all_x)), \(j) stats::sd(all_x[, j]))
  nll <- function(par) {
    -sum(purrr::map_dbl(groups, \(g) {
      s <- as.vector(sweep(g[["x"]], 2, sds, "/") %*% par)
      s[g[["win"]]] - log(sum(exp(s)))
    })) + 0.05 * sum(par^2)
  }
  opt <- stats::optim(c(0, 0), nll, method = "BFGS", hessian = TRUE)
  scale_back <- diag(1 / sds)
  list(
    a_eta = opt[["par"]][1] / sds[1], b_win = opt[["par"]][2] / sds[2],
    vcov = scale_back %*% solve(opt[["hessian"]]) %*% scale_back,
    n_seasons = length(groups),
    n_finalists = mean(purrr::map_int(groups, \(g) nrow(g[["x"]])))
  )
}

fit_tiers <- function(fd) {
  d <- fd |>
    dplyr::group_by(season, episode) |>
    dplyr::filter(dplyr::n() >= 6) |>
    dplyr::ungroup()
  list(high_share = mean(d[["placement"]] == "HIGH"), low_share = mean(d[["placement"]] == "LOW"))
}

fit_aux <- function(fd, history, placement_fit, rules) {
  list(
    lipsync = fit_lipsync(fd, placement_fit),
    mini = fit_mini(fd, placement_fit),
    finale = fit_finale(history, placement_fit, rules),
    tiers = fit_tiers(fd)
  )
}

fit_bundle <- function(history, rules, which = c("clmm", "pl")) {
  fd <- prepare_fit_data(history, rules)
  placement <- list(clmm = fit_clmm, pl = fit_pl)[which] |> purrr::map(\(f) f(fd))
  aux <- purrr::map(placement, \(p) fit_aux(fd, history, p, rules))
  list(placement = placement, aux = aux, n_rows = nrow(fd))
}

placement_draw_params <- function(bundle, type, n_draws) {
  p <- bundle[["placement"]][[type]]
  a <- bundle[["aux"]][[type]]
  beta_hat <- unlist(p[["beta"]])[p[["features"]]]
  bd <- mvn_draws(n_draws, beta_hat, p[["vcov"]])
  ld <- mvn_draws(n_draws, unlist(a[["lipsync"]][["coef"]]), a[["lipsync"]][["vcov"]])
  fd <- mvn_draws(n_draws, c(a[["finale"]][["a_eta"]], a[["finale"]][["b_win"]]), a[["finale"]][["vcov"]])
  md <- stats::rnorm(n_draws, a[["mini"]][["gamma"]], sqrt(a[["mini"]][["var"]]))
  purrr::map(seq_len(n_draws), \(i) {
    list(
      placement = list(
        features = p[["features"]],
        beta = stats::setNames(as.list(bd[i, ]), p[["features"]]),
        noise = p[["noise"]], sigma_u = p[["sigma_u"]]
      ),
      lipsync = stats::setNames(as.list(ld[i, ]), names(a[["lipsync"]][["coef"]])),
      mini = list(gamma = md[i], lambda = a[["mini"]][["lambda"]]),
      finale = list(a_eta = fd[i, 1], b_win = fd[i, 2]),
      tiers = a[["tiers"]]
    )
  })
}

point_params <- function(bundle, type) {
  placement_draw_params(bundle, type, 1L)[[1]] |>
    (\(p) {
      b <- bundle[["placement"]][[type]]
      a <- bundle[["aux"]][[type]]
      p[["placement"]][["beta"]] <- b[["beta"]]
      p[["lipsync"]] <- a[["lipsync"]][["coef"]]
      p[["mini"]][["gamma"]] <- a[["mini"]][["gamma"]]
      p[["finale"]] <- list(a_eta = a[["finale"]][["a_eta"]], b_win = a[["finale"]][["b_win"]])
      p
    })()
}
