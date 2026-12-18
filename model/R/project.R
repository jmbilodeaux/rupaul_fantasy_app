load_fit_draws <- function(fit_dir, type = "auto") {
  meta <- read_json_file(file.path(fit_dir, "meta.json"))
  chosen <- if (identical(type, "auto")) meta[["selected_placement_model"]] else type
  fit <- read_json_file(file.path(fit_dir, stringr::str_c("params_", chosen, ".json")))
  draws <- purrr::map(seq_len(nrow(fit[["draws"]][["beta"]])), \(i) {
    list(
      placement = list(
        features = fit[["features"]],
        beta = stats::setNames(as.list(fit[["draws"]][["beta"]][i, ]), fit[["features"]]),
        noise = fit[["noise"]], sigma_u = fit[["sigma_u"]]
      ),
      lipsync = stats::setNames(as.list(fit[["draws"]][["lipsync"]][i, ]), c("ls_rate", "track", "eta")),
      mini = list(gamma = fit[["draws"]][["mini_gamma"]][i], lambda = fit[["mini_lambda"]]),
      finale = list(a_eta = fit[["draws"]][["finale"]][i, 1], b_win = fit[["draws"]][["finale"]][i, 2]),
      tiers = fit[["tiers"]]
    )
  })
  list(draws = draws, type = chosen, meta = meta)
}

prepare_sim_state <- function(base_state, params) {
  n <- length(base_state[["queen_id"]])
  st <- base_state
  st[["u"]] <- stats::rnorm(n, 0, params[["placement"]][["sigma_u"]])
  st[["rates"]] <- purrr::map(base_state[["rate_post"]], \(p) stats::rgamma(n, shape = p[["shape"]], rate = p[["rate"]]))
  st
}

run_sims <- function(model_state, schedule, draws, rules, n_sims, known, workers = 1L) {
  one <- function(i) {
    params <- pick_draw(draws, i)
    st <- prepare_sim_state(model_state, params)
    sim <- sim_season(st, schedule, params, rules, known)
    list(
      counts = sim[["code_counts"]], winner = sim[["finale"]][["winner"]],
      order = sim[["finale"]][["order"]], finalists = sim[["finale"]][["finalists"]],
      mc = sim[["finale"]][["miss_congeniality"]]
    )
  }
  if (workers > 1L && requireNamespace("furrr", quietly = TRUE)) {
    future::plan(future::multisession, workers = workers)
    on.exit(future::plan(future::sequential), add = TRUE)
    furrr::future_map(seq_len(n_sims), one, .options = furrr::furrr_options(seed = TRUE))
  } else {
    purrr::map(seq_len(n_sims), one)
  }
}

place_weights <- function(totals, places = 3L) {
  a <- purrr::map_int(totals, \(v) sum(totals > v))
  t <- purrr::map_int(totals, \(v) sum(totals == v))
  purrr::map(seq_len(places), \(k) as.numeric(a < k & k <= a + t) / t) |>
    purrr::map(\(w) w)
}

project_league <- function(sims, teams, league_pts, model_state, rules, bonus_on, known_h) {
  code_names <- c("A", "B", "C", "D", "E", "F", "G")
  ids <- model_state[["state"]][["queen_id"]]
  n_sims <- length(sims)
  q_pts <- purrr::map(sims, \(s) {
    base <- as.vector(s[["counts"]] %*% league_pts[code_names])
    bonus <- if (bonus_on) {
      league_pts[["K"]] * (ids %in% s[["finalists"]]) + league_pts[["I"]] * (ids == s[["winner"]]) +
        league_pts[["J"]] * (ids == s[["mc"]])
    } else 0
    base + bonus
  }) |>
    do.call(what = rbind)
  member <- do.call(rbind, teams[["member"]])
  totals <- q_pts %*% t(member)
  if (bonus_on) {
    winners <- purrr::map_dbl(sims, "winner")
    picks <- teams[["pick"]]
    totals <- totals + league_pts[["H"]] * outer(winners, ifelse(is.na(picks), -1, picks), "==")
  }
  totals <- sweep(totals, 2, teams[["current_points"]], "+")
  n_p <- ncol(totals)
  weights <- purrr::map(seq_len(n_sims), \(i) place_weights(totals[i, ]))
  place_p <- purrr::map(1:3, \(k) {
    rowmeans <- purrr::map(weights, \(w) w[[k]]) |> do.call(what = rbind)
    colMeans(rowmeans)
  })
  purrr::map(seq_len(n_p), \(j) {
    v <- totals[, j]
    list(
      player_id = teams[["player_id"]][j], name = teams[["name"]][j],
      current_points = as.integer(round(teams[["current_points"]][j])),
      p_first = round(place_p[[1]][j], 4), p_second = round(place_p[[2]][j], 4),
      p_third = round(place_p[[3]][j], 4),
      p_top3 = round(place_p[[1]][j] + place_p[[2]][j] + place_p[[3]][j], 4),
      exp_final = round(mean(v), 2), sd_final = round(stats::sd(v), 2),
      final_samples = as.integer(round(v))
    )
  })
}

run_projection <- function(bundle, cfg, rules, fit_dir, n_sims, seed, workers = 1L) {
  set.seed(seed)
  fit <- load_fit_draws(fit_dir, cfg[["projection"]][["placement_model"]])
  ms <- build_model_state(bundle, rules)
  schedule <- build_schedule(ms[["state"]], ms[["aired"]], ms[["total"]], rules)
  season <- bundle[["seasons"]]
  known <- list(
    winner = if (is.na(season[["season_winner"]][1])) NULL else season[["season_winner"]][1],
    miss_congeniality = if (is.na(season[["miss_congen"]][1])) NULL else season[["miss_congen"]][1]
  )
  sc <- scores_long(bundle)
  bonus_on <- !any(sc[["code"]] %in% c("I", "J", "K"), na.rm = TRUE)
  draws <- fit[["draws"]]
  draws <- purrr::map(draws, \(d) {
    d[["mini"]][["lambda"]] <- ms[["state"]][["mini_lambda"]]
    d
  })
  sims <- run_sims(ms[["state"]], schedule, draws, rules, n_sims, known, workers)
  ids <- ms[["state"]][["queen_id"]]
  pts <- league_points(bundle, cfg[["league_ids"]][[1]], rules)
  code_names <- c("A", "B", "C", "D", "E", "F", "G")
  q_rem <- purrr::map(sims, \(s) {
    as.vector(s[["counts"]] %*% pts[code_names]) +
      if (bonus_on) {
        pts[["K"]] * (ids %in% s[["finalists"]]) + pts[["I"]] * (ids == s[["winner"]]) +
          pts[["J"]] * (ids == s[["mc"]])
      } else 0
  }) |>
    do.call(what = rbind)
  winners <- purrr::map_dbl(sims, "winner")
  top3 <- purrr::map(sims, \(s) head(s[["order"]], 3L))
  queens <- purrr::map(seq_along(ids), \(j) {
    qs <- q_rem[, j]
    list(
      queen_id = ids[j], name = ms[["queens"]][["name"]][j], alive = ms[["state"]][["alive"]][j],
      p_win_season = round(mean(winners == ids[j]), 4),
      p_top3 = round(mean(purrr::map_lgl(top3, \(t) ids[j] %in% t)), 4),
      exp_remaining_points = round(mean(qs), 2), sd_remaining_points = round(stats::sd(qs), 2),
      p10 = round(unname(stats::quantile(qs, 0.1)), 1), p90 = round(unname(stats::quantile(qs, 0.9)), 1)
    )
  })
  league_ids <- unlist(cfg[["league_ids"]])
  leagues <- purrr::map(league_ids, \(lid) {
    teams <- build_teams(bundle, lid, rules)
    list(league_id = lid, players = project_league(sims, teams, league_points(bundle, lid, rules), ms, rules, bonus_on))
  })
  list(
    meta = list(
      generated_at = format(Sys.time(), "%Y-%m-%dT%H:%M:%SZ", tz = "UTC"),
      input_stamp = compute_input_stamp(bundle, cfg[["season_id"]]),
      season_id = as.integer(cfg[["season_id"]]),
      aired_episodes = as.integer(ms[["aired"]]), total_episodes = as.integer(ms[["total"]]),
      n_sims = as.integer(n_sims), model = cfg[["projection"]][["model_label"]], seed = as.integer(seed)
    ),
    queens = queens, leagues = leagues
  )
}

write_projection <- function(proj, path) {
  dir.create(dirname(path), recursive = TRUE, showWarnings = FALSE)
  tmp <- stringr::str_c(path, ".tmp")
  jsonlite::write_json(proj, tmp, auto_unbox = TRUE, digits = 4, null = "null", na = "null")
  file.rename(tmp, path)
  invisible(path)
}
