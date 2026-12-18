silent_spec <- function(spec) utils::modifyList(spec, list(mini = FALSE, noise = FALSE))

state_from_feature_rows <- function(d) {
  st <- initial_state(d[["queen_id"]])
  st[["wins"]] <- d[["prior_wins"]]
  st[["bottoms"]] <- d[["prior_bottoms"]]
  st[["n_eps"]] <- d[["prior_n"]]
  st[["n_bottom_den"]] <- d[["prior_n"]]
  st[["ls_wins"]] <- d[["prior_ls_wins"]]
  st[["ls_n"]] <- d[["prior_ls_n"]]
  st
}

episode_label_matrix <- function(d, params, rules, n_sims) {
  st <- state_from_feature_rows(d)
  spec <- silent_spec(default_spec(0L, n_elim = sum(d[["placement"]] == "ELIM"), n_win = max(1L, sum(d[["placement"]] == "WIN"))))
  purrr::map(seq_len(n_sims), \(i) {
    st[["u"]] <- stats::rnorm(nrow(d), 0, params[["placement"]][["sigma_u"]])
    sim_episode(st, spec, params, rules)[["result"]][["placement"]]
  }) |>
    do.call(what = rbind)
}

episode_metrics <- function(d, params, rules, n_sims, base_probs) {
  lab <- episode_label_matrix(d, params, rules, n_sims)
  m <- nrow(d)
  smooth <- \(cnt) (cnt + 0.5) / (n_sims + 0.5 * m)
  is_win <- d[["placement"]] == "WIN"
  is_elim <- d[["placement"]] == "ELIM"
  p_win <- smooth(colSums(lab == "WIN"))
  p_elim <- smooth(colSums(lab == "ELIM"))
  lv <- unlist(rules[["placement_levels"]])
  cum_pred <- purrr::map(seq_len(5), \(k) colMeans(matrix(match(lab, lv) <= k, nrow = nrow(lab))))
  obs <- match(d[["placement"]], lv)
  rps <- mean(purrr::map_dbl(seq_len(m), \(j) {
    mean(purrr::map_dbl(seq_len(5), \(k) (cum_pred[[k]][j] - as.numeric(obs[j] <= k))^2))
  }))
  base_cum <- cumsum(base_probs)[1:5]
  rps_base <- mean(purrr::map_dbl(seq_len(m), \(j) mean((base_cum - as.numeric(obs[j] <= seq_len(5)))^2)))
  tibble::tibble(
    ll_win = if (any(is_win)) -mean(log(p_win[is_win])) else NA_real_,
    ll_elim = if (any(is_elim)) -mean(log(p_elim[is_elim])) else NA_real_,
    ll_win_uniform = if (any(is_win)) log(m) else NA_real_,
    ll_elim_uniform = if (any(is_elim)) log(m) else NA_real_,
    rps = rps, rps_base = rps_base
  )
}

season_counts_at <- function(rows, k_eps) {
  eps <- sort(unique(rows[["episode"]]))
  last_ep <- if (k_eps == 0) -Inf else eps[k_eps]
  seen <- rows |> dplyr::filter(episode <= last_ep)
  all_q <- unique(rows[["queen_id"]])
  agg <- seen |>
    dplyr::group_by(queen_id) |>
    dplyr::summarise(
      wins = sum(placement == "WIN"), bottoms = sum(placement %in% c("LOW", "BTM2", "ELIM")),
      n = dplyr::n(), ls_n = sum(placement %in% c("BTM2", "ELIM")), ls_wins = sum(placement == "BTM2"),
      .groups = "drop"
    )
  future_q <- rows |> dplyr::filter(episode > last_ep) |> dplyr::pull(queen_id) |> unique()
  d <- tibble::tibble(queen_id = all_q) |>
    dplyr::left_join(agg, by = "queen_id") |>
    dplyr::mutate(dplyr::across(c(wins, bottoms, n, ls_n, ls_wins), \(v) dplyr::coalesce(as.numeric(v), 0)))
  st <- initial_state(d[["queen_id"]])
  st[["alive"]] <- d[["queen_id"]] %in% future_q
  st[["wins"]] <- d[["wins"]]
  st[["bottoms"]] <- d[["bottoms"]]
  st[["n_eps"]] <- d[["n"]]
  st[["n_bottom_den"]] <- d[["n"]]
  st[["ls_wins"]] <- d[["ls_wins"]]
  st[["ls_n"]] <- d[["ls_n"]]
  list(state = st, n_remaining = sum(eps > last_ep))
}

snapshot_winner_probs <- function(rows, n_final, k_eps, draws, rules, n_sims) {
  sc <- season_counts_at(rows, k_eps)
  st <- sc[["state"]]
  r <- rules
  r[["schedule"]][["n_finalists"]] <- n_final
  schedule <- build_schedule(st, k_eps, k_eps + sc[["n_remaining"]] + 1L, r) |> purrr::map(silent_spec)
  winners <- purrr::map(seq_len(n_sims), \(i) {
    params <- pick_draw(draws, i)
    s <- st
    s[["u"]] <- stats::rnorm(length(s[["queen_id"]]), 0, params[["placement"]][["sigma_u"]])
    sim_season(s, schedule, params, r)[["finale"]][["winner"]]
  }) |>
    unlist()
  ids <- st[["queen_id"]]
  alive <- ids[st[["alive"]]]
  cnt <- purrr::map_dbl(alive, \(q) sum(winners == q))
  feats <- state_features(st, rules[["feature_shrink"]])
  track <- (feats[["win_rate"]] - feats[["bottom_rate"]])[st[["alive"]]]
  tibble::tibble(
    queen_id = alive,
    p_model = (cnt + 0.5) / (n_sims + 0.5 * length(alive)),
    p_uniform = 1 / length(alive),
    p_track = softmax(rules[["baseline_track_scale"]] * track)
  )
}

winner_scores <- function(probs, winner_id) {
  y <- as.numeric(probs[["queen_id"]] == winner_id)
  purrr::map_dfr(c(model = "p_model", uniform = "p_uniform", track = "p_track"), \(col) {
    p <- probs[[col]]
    tibble::tibble(brier = sum((p - y)^2), logloss = -log(p[y == 1]))
  }, .id = "method")
}

fold_draws <- function(bundle, type, n_draws) {
  placement_draw_params(bundle, type, n_draws)
}

loso_validate <- function(history, rules, cfg, types = c("clmm", "pl")) {
  seasons <- sort(unique(history[["rows"]][["season"]]))
  fit_cfg <- cfg[["fit"]]
  snaps <- unlist(fit_cfg[["cv_snapshots"]])
  per_season <- purrr::map(seasons, \(s) {
    train <- list(rows = dplyr::filter(history[["rows"]], season != s), finales = dplyr::filter(history[["finales"]], season != s))
    test_rows <- dplyr::filter(history[["rows"]], season == s)
    n_final <- sum(history[["finales"]][["season"]] == s)
    winner <- history[["finales"]] |> dplyr::filter(season == s, is_winner) |> dplyr::pull(queen_id)
    if (length(winner) != 1 || nrow(test_rows) == 0) return(NULL)
    bundle <- fit_bundle(train, rules, which = types)
    base_probs <- prepare_fit_data(train, rules)[["placement"]] |>
      (\(p) as.numeric(table(factor(p, levels = unlist(rules[["placement_levels"]]))) / length(p)))()
    test_fd <- prepare_fit_data(list(rows = test_rows), rules)
    ep_groups <- test_fd |> dplyr::group_split(episode)
    purrr::map(types, \(ty) {
      draws <- fold_draws(bundle, ty, 30L)
      pt <- point_params(bundle, ty)
      ep <- purrr::map_dfr(ep_groups, \(g) episode_metrics(g, pt, rules, fit_cfg[["cv_sims_per_episode"]], base_probs)) |>
        dplyr::summarise(dplyr::across(dplyr::everything(), \(v) mean(v, na.rm = TRUE))) |>
        dplyr::mutate(model = ty, season = s, kind = "episode")
      sn <- purrr::map(snaps, \(k) {
        pr <- snapshot_winner_probs(test_rows, n_final, k, draws, rules, fit_cfg[["cv_season_sims"]])
        list(
          scores = winner_scores(pr, winner) |> dplyr::mutate(snapshot = k, season = s),
          calib = pr |> dplyr::mutate(snapshot = k, season = s, is_winner = queen_id == winner)
        )
      })
      list(
        episode = ep,
        scores = dplyr::bind_rows(purrr::map(sn, "scores")) |> dplyr::filter(method == "model") |> dplyr::mutate(model = ty),
        baselines = dplyr::bind_rows(purrr::map(sn, "scores")) |> dplyr::filter(method != "model") |> dplyr::mutate(model = "baseline"),
        calib = dplyr::bind_rows(purrr::map(sn, "calib")) |> dplyr::mutate(model = ty)
      )
    }) |>
      purrr::set_names(types)
  }) |>
    purrr::compact()
  flat <- \(field) purrr::map(per_season, \(ps) purrr::map(ps, field)) |> purrr::list_flatten() |> dplyr::bind_rows()
  list(
    episode = flat("episode"), scores = flat("scores"),
    baselines = flat("baselines") |> dplyr::distinct(method, snapshot, season, .keep_all = TRUE),
    calib = flat("calib")
  )
}

summarise_cv <- function(cv) {
  ep <- cv[["episode"]] |>
    tidyr::pivot_longer(c(ll_win, ll_elim, ll_win_uniform, ll_elim_uniform, rps, rps_base), names_to = "metric", values_to = "value") |>
    dplyr::mutate(snapshot = NA_integer_)
  winner_model <- cv[["scores"]] |>
    dplyr::select(model, season, snapshot, brier, logloss) |>
    tidyr::pivot_longer(c(brier, logloss), names_to = "metric", values_to = "value") |>
    dplyr::mutate(metric = stringr::str_c("winner_", metric))
  winner_base <- cv[["baselines"]] |>
    dplyr::select(model = method, season, snapshot, brier, logloss) |>
    tidyr::pivot_longer(c(brier, logloss), names_to = "metric", values_to = "value") |>
    dplyr::mutate(metric = stringr::str_c("winner_", metric))
  dplyr::bind_rows(dplyr::select(ep, model, season, snapshot, metric, value), winner_model, winner_base) |>
    dplyr::group_by(model, metric, snapshot) |>
    dplyr::summarise(mean = mean(value), se = stats::sd(value) / sqrt(dplyr::n()), n_folds = dplyr::n(), .groups = "drop")
}

paired_vs_baseline <- function(cv) {
  base <- cv[["baselines"]] |>
    dplyr::select(baseline = method, season, snapshot, b_brier = brier, b_ll = logloss)
  cv[["scores"]] |>
    dplyr::inner_join(base, by = c("season", "snapshot"), relationship = "many-to-many") |>
    dplyr::group_by(model, baseline, snapshot) |>
    dplyr::summarise(
      d_brier = mean(brier - b_brier), se_brier = stats::sd(brier - b_brier) / sqrt(dplyr::n()),
      d_logloss = mean(logloss - b_ll), se_logloss = stats::sd(logloss - b_ll) / sqrt(dplyr::n()),
      n_folds = dplyr::n(), .groups = "drop"
    )
}

calibration_table <- function(calib, breaks) {
  calib |>
    dplyr::filter(snapshot > 0) |>
    dplyr::mutate(bin = cut(p_model, breaks = breaks, include.lowest = TRUE)) |>
    dplyr::group_by(model, bin) |>
    dplyr::summarise(
      mean_pred = mean(p_model), obs_freq = mean(is_winner), n = dplyr::n(), .groups = "drop"
    )
}

plot_calibration <- function(tab, path) {
  p <- ggplot2::ggplot(tab, ggplot2::aes(mean_pred, obs_freq, colour = model, size = n)) +
    ggplot2::geom_abline(slope = 1, intercept = 0, linetype = 2, colour = "grey50") +
    ggplot2::geom_point() +
    ggplot2::geom_line(ggplot2::aes(group = model), linewidth = 0.4, show.legend = FALSE) +
    ggplot2::labs(
      x = "predicted season-winner probability", y = "observed frequency",
      title = "Leave-one-season-out calibration (snapshots after episodes 3 and 6)"
    ) +
    ggplot2::theme_minimal()
  dir.create(dirname(path), recursive = TRUE, showWarnings = FALSE)
  ggplot2::ggsave(path, p, width = 6, height = 5, dpi = 150)
}
