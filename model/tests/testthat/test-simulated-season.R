truth_pl <- synthetic_truth("gumbel", sigma_u = 0)
set.seed(2026)
hist_pl <- synthetic_history(80, truth_pl, test_rules)
fd_pl <- prepare_fit_data(hist_pl, test_rules)

test_that("parameter recovery: placement, lip sync and mini-challenge models recover the known generating process", {
  fit <- fit_pl(fd_pl)
  est <- unlist(fit[["beta"]])
  se <- sqrt(diag(fit[["vcov"]]))
  truth <- unlist(truth_pl[["placement"]][["beta"]])[names(est)]
  cat(sprintf("PL recovery: est %s | truth %s | se %s\n",
    str_c(round(est, 3), collapse = ","), str_c(truth, collapse = ","), str_c(round(se, 3), collapse = ",")), file = stderr())
  expect_true(all(abs(est - truth) < 4 * se))
  expect_true(all(abs(est - truth) < 0.5))

  ls <- fit_lipsync(fd_pl, fit)
  ls_est <- unlist(ls[["coef"]])
  ls_se <- sqrt(diag(ls[["vcov"]]))
  ls_truth <- unlist(truth_pl[["lipsync"]])[names(ls_est)]
  expect_true(all(abs(ls_est - ls_truth) < 4 * ls_se))
  expect_gt(ls_est[["track"]] + ls_est[["eta"]], 0)

  mi <- fit_mini(fd_pl, fit)
  expect_lt(abs(mi[["gamma"]] - truth_pl[["mini"]][["gamma"]]), 4 * sqrt(mi[["var"]]))
})

test_that("parameter recovery: cumulative-link model recovers effect directions (scale differs by design)", {
  truth_cl <- synthetic_truth("logistic", sigma_u = 0.6)
  set.seed(7)
  fd_cl <- prepare_fit_data(synthetic_history(80, truth_cl, test_rules), test_rules)
  fit <- fit_clmm(fd_cl)
  z <- unlist(fit[["beta"]]) / sqrt(diag(fit[["vcov"]]))
  expect_gt(z[["win_rate"]], 3)
  expect_lt(z[["bottom_rate"]], -3)
  th <- unlist(fit[["thresholds"]])
  expect_true(all(diff(th) > 0))
})

test_that("simulator invariants hold on every simulated episode", {
  set.seed(99)
  pts <- unlist(test_rules[["points"]])[c("A", "B", "C", "D", "E", "F", "G")]
  specs <- list(
    default_spec(1L), default_spec(2L, n_elim = 0L), default_spec(3L, n_elim = 2L),
    default_spec(4L, n_win = 2L), default_spec(5L), default_spec(6L), default_spec(7L), default_spec(8L)
  )
  checks <- purrr::map(seq_len(60), \(i) {
    st <- synthetic_state("INV", truth_pl, 14L, test_rules)
    st[["u"]] <- stats::rnorm(14, 0, 0.5)
    sim <- sim_season(st, specs, truth_pl, test_rules)
    prev_alive <- seq_len(14)
    purrr::map_dfr(seq_along(sim[["results"]]), \(e) {
      r <- sim[["results"]][[e]]
      sp <- specs[[e]]
      tibble::tibble(
        n_win_ok = sum(r[["placement"]] == "WIN") == sp[["n_win"]],
        n_elim_ok = sum(r[["placement"]] == "ELIM") == sp[["n_elim"]],
        no_dead = all(r[["queen_id"]] %in% st[["queen_id"]][prev_alive]) && length(r[["queen_id"]]) == length(prev_alive),
        points_ok = isTRUE(all.equal(r[["points"]], as.vector(r[["codes"]] %*% pts))),
        one_win_code = sum(r[["codes"]][, "D"]) == sp[["n_win"]],
        elim_scored_nothing_later = {
          elim <- r[["queen_id"]][r[["placement"]] == "ELIM"]
          later <- sim[["results"]][seq_len(length(sim[["results"]]))[seq_len(length(sim[["results"]])) > e]]
          !any(purrr::map_lgl(later, \(l) any(elim %in% l[["queen_id"]])))
        },
        prev_alive_update = {
          prev_alive <<- which(st[["queen_id"]] %in% r[["queen_id"]][r[["placement"]] != "ELIM"])
          TRUE
        }
      )
    })
  }) |>
    dplyr::bind_rows()
  expect_true(all(checks[["n_win_ok"]]))
  expect_true(all(checks[["n_elim_ok"]]))
  expect_true(all(checks[["no_dead"]]))
  expect_true(all(checks[["points_ok"]]))
  expect_true(all(checks[["one_win_code"]]))
  expect_true(all(checks[["elim_scored_nothing_later"]]))
})

test_that("returning-queen format re-enters an eliminated queen only when specified", {
  set.seed(5)
  st <- synthetic_state("RET", truth_pl, 8L, test_rules)
  st[["alive"]][3] <- FALSE
  plain <- sim_episode(st, default_spec(1L), truth_pl, test_rules)
  expect_false(st[["queen_id"]][3] %in% plain[["result"]][["queen_id"]])
  spec <- utils::modifyList(default_spec(1L), list(returning = st[["queen_id"]][3]))
  ret <- sim_episode(st, spec, truth_pl, test_rules)
  expect_true(st[["queen_id"]][3] %in% ret[["result"]][["queen_id"]])
})

winner_skill_scores <- function(truth, seed, label) {
  set.seed(seed)
  train <- synthetic_history(60, truth, test_rules, prefix = "TRN")
  test_seasons <- purrr::map(seq_len(40), \(i) synthetic_season(sprintf("TST%03d", i), truth, test_rules))
  bundle <- fit_bundle(train, test_rules, which = "pl")
  draws <- placement_draw_params(bundle, "pl", 30L)
  scores <- purrr::map_dfr(test_seasons, \(s) {
    winner <- s[["finales"]][["queen_id"]][s[["finales"]][["is_winner"]]]
    purrr::map_dfr(c(0L, 3L, 6L), \(k) {
      pr <- snapshot_winner_probs(s[["rows"]], 4L, k, draws, test_rules, 200L)
      winner_scores(pr, winner) |> dplyr::mutate(snapshot = k, season = s[["rows"]][["season"]][1])
    })
  })
  summ <- scores |>
    dplyr::group_by(method, snapshot) |>
    dplyr::summarise(brier = mean(brier), logloss = mean(logloss), .groups = "drop")
  cat(label, "held-out winner scores (40 seasons):\n", str_c(utils::capture.output(print(as.data.frame(summ))), collapse = "\n"), "\n", file = stderr())
  paired <- scores |>
    dplyr::filter(snapshot > 0) |>
    dplyr::select(method, snapshot, season, logloss, brier) |>
    tidyr::pivot_wider(names_from = method, values_from = c(logloss, brier))
  d_uni <- paired[["logloss_model"]] - paired[["logloss_uniform"]]
  d_trk <- paired[["logloss_model"]] - paired[["logloss_track"]]
  cat(sprintf("%s paired logloss model-uniform: %.3f (se %.3f); model-track: %.3f (se %.3f)", label,
    mean(d_uni), stats::sd(d_uni) / sqrt(length(d_uni)), mean(d_trk), stats::sd(d_trk) / sqrt(length(d_trk))), "\n", file = stderr())
  list(scores = scores, paired = paired, d_uni = d_uni, d_trk = d_trk)
}

test_that("season-winner forecasts beat the uniform and track-record baselines on held-out synthetic seasons", {
  res <- winner_skill_scores(synthetic_truth("gumbel", sigma_u = 0), 31, "[known process, no hidden skill]")
  paired <- res[["paired"]]
  expect_lt(mean(res[["d_uni"]]), -2 * stats::sd(res[["d_uni"]]) / sqrt(length(res[["d_uni"]])))
  expect_lt(mean(res[["d_trk"]]), 2 * stats::sd(res[["d_trk"]]) / sqrt(length(res[["d_trk"]])))
  expect_lt(mean(paired[["brier_model"]] - paired[["brier_uniform"]]), 0)
  at0 <- res[["scores"]] |> dplyr::filter(snapshot == 0) |> dplyr::group_by(method) |> dplyr::summarise(l = mean(logloss))
  expect_lt(abs(at0[["l"]][at0[["method"]] == "model"] - at0[["l"]][at0[["method"]] == "uniform"]), 0.15)
})

test_that("with hidden persistent skill (sigma_u = 0.5) the model still beats uniform; track-record gap is reported", {
  res <- winner_skill_scores(synthetic_truth("gumbel", sigma_u = 0.5), 32, "[hidden skill sd 0.5]")
  expect_lt(mean(res[["d_uni"]]), -2 * stats::sd(res[["d_uni"]]) / sqrt(length(res[["d_uni"]])))
})

test_that("features use only strictly prior episodes (no leakage)", {
  shrink <- test_rules[["feature_shrink"]]
  rows <- hist_pl[["rows"]]
  base <- build_features(rows, shrink)
  cut_ep <- 5L
  scrambled <- rows |>
    dplyr::group_by(season, episode) |>
    dplyr::mutate(placement = if (dplyr::first(episode) >= cut_ep) sample(placement) else placement) |>
    dplyr::ungroup()
  alt <- build_features(scrambled, shrink)
  key <- c("season", "queen_id", "episode")
  cols <- c("win_rate", "bottom_rate", "ls_rate", "track", "prior_n", "prior_wins")
  joined <- dplyr::inner_join(base, alt, by = key, suffix = c("_a", "_b"))
  upto <- joined |> dplyr::filter(episode <= cut_ep)
  expect_true(all(purrr::map_lgl(cols, \(cl) isTRUE(all.equal(upto[[str_c(cl, "_a")]], upto[[str_c(cl, "_b")]])))))
  after <- joined |> dplyr::filter(episode > cut_ep)
  expect_true(any(after[["win_rate_a"]] != after[["win_rate_b"]] | after[["bottom_rate_a"]] != after[["bottom_rate_b"]]))
  manual <- rows |>
    dplyr::filter(season == rows[["season"]][1], queen_id == rows[["queen_id"]][1]) |>
    dplyr::arrange(episode)
  expect_equal(
    base |> dplyr::filter(season == manual[["season"]][1], queen_id == manual[["queen_id"]][1]) |>
      dplyr::arrange(episode) |> dplyr::pull(prior_wins),
    dplyr::lag(cumsum(manual[["placement"]] == "WIN"), default = 0)
  )
})

check_contract <- function(proj, n_sims) {
  expect_named(proj[["meta"]], c("generated_at", "input_stamp", "season_id", "aired_episodes", "total_episodes", "n_sims", "model", "seed"), ignore.order = TRUE)
  expect_equal(proj[["meta"]][["n_sims"]], n_sims)
  expect_equal(proj[["meta"]][["model"]], "placement-sim-v1")
  expect_equal(sum(proj[["queens"]][["p_win_season"]]), 1, tolerance = 0.01)
  expect_true(all(proj[["queens"]][["p10"]] <= proj[["queens"]][["p90"]]))
  expect_true(all(proj[["queens"]][["p_win_season"]][!proj[["queens"]][["alive"]]] == 0))
  pl <- proj[["leagues"]][["players"]][[1]]
  expect_equal(sum(pl[["p_first"]]), 1, tolerance = 0.01)
  expect_equal(sum(pl[["p_second"]]), 1, tolerance = 0.01)
  expect_equal(sum(pl[["p_third"]]), 1, tolerance = 0.01)
  expect_equal(pl[["p_top3"]], pl[["p_first"]] + pl[["p_second"]] + pl[["p_third"]], tolerance = 0.002)
  samples <- do.call(rbind, pl[["final_samples"]])
  expect_equal(ncol(samples), n_sims)
  expect_true(all(samples >= matrix(pl[["current_points"]], nrow = nrow(samples), ncol = ncol(samples)) - 25))
  expect_equal(rowMeans(samples), pl[["exp_final"]], tolerance = 0.01)
  indep <- independent_place_probs(t(samples))
  expect_equal(indep[, 1], pl[["p_first"]], tolerance = 0.002)
  expect_equal(indep[, 2], pl[["p_second"]], tolerance = 0.002)
  expect_equal(indep[, 3], pl[["p_third"]], tolerance = 0.002)
}

test_that("end to end: synthetic in-progress season runs through project --input and is deterministic", {
  skip_if_not(file.exists(file.path(test_root, "model", "fit", "meta.json")), "fit files missing")
  set.seed(404)
  bundle <- synthetic_bundle(synthetic_truth("gumbel", 0.5), test_rules)
  fx <- tempfile(fileext = ".json")
  write_bundle(bundle, fx)
  out1 <- tempfile(fileext = ".json")
  out2 <- tempfile(fileext = ".json")
  expect_equal(run_project_cli(fx, out1, 300, seed = 11), 0)
  expect_equal(run_project_cli(fx, out2, 300, seed = 11), 0)
  p1 <- jsonlite::read_json(out1, simplifyVector = TRUE)
  p2 <- jsonlite::read_json(out2, simplifyVector = TRUE)
  check_contract(p1, 300)
  expect_equal(p1[["meta"]][["aired_episodes"]], 4)
  p1[["meta"]][["generated_at"]] <- NULL
  p2[["meta"]][["generated_at"]] <- NULL
  expect_identical(p1, p2)
  expected_current <- bundle[["episode_queen_scores"]] |>
    dplyr::mutate(pts = purrr::map_dbl(codes, \(cd) sum(unlist(test_rules[["points"]])[cd]))) |>
    dplyr::group_by(queen_id) |>
    dplyr::summarise(total = sum(pts), .groups = "drop")
  sub <- bundle[["team_submissions"]]
  exp_pts <- purrr::map_dbl(sub[["queen_ids"]], \(ids) sum(expected_current[["total"]][expected_current[["queen_id"]] %in% ids]))
  got <- p1[["leagues"]][["players"]][[1]]
  expect_equal(got[["current_points"]][match(bundle[["players"]][["id"]], got[["player_id"]])], exp_pts)
  out3 <- tempfile(fileext = ".json")
  expect_equal(run_project_cli(fx, out3, 300, seed = 12), 0)
  p3 <- jsonlite::read_json(out3, simplifyVector = TRUE)
  expect_false(identical(p3[["leagues"]][["players"]][[1]][["final_samples"]], p1[["leagues"]][["players"]][[1]][["final_samples"]]))
})

test_that("projection fails loudly and leaves an existing output untouched when the input is unreadable", {
  skip_if_not(file.exists(file.path(test_root, "model", "fit", "meta.json")), "fit files missing")
  out <- tempfile(fileext = ".json")
  writeLines("{\"keep\": true}", out)
  status <- run_project_cli(tempfile(fileext = ".json"), out, 100)
  expect_gt(status, 0)
  expect_equal(readLines(out), "{\"keep\": true}")
})

test_that("regression: live 8-episode snapshot runs end to end", {
  skip_if_not(file.exists(file.path(test_root, "model", "fit", "meta.json")), "fit files missing")
  fx <- file.path(test_root, "model", "tests", "testthat", "fixtures", "live_snapshot.json")
  skip_if_not(file.exists(fx), "live snapshot missing")
  out <- tempfile(fileext = ".json")
  expect_equal(run_project_cli(fx, out, 400, seed = 3), 0)
  proj <- jsonlite::read_json(out, simplifyVector = TRUE)
  check_contract(proj, 400)
  expect_equal(proj[["meta"]][["aired_episodes"]], 8)
  expect_equal(proj[["meta"]][["total_episodes"]], 16)
  pl <- proj[["leagues"]][["players"]][[1]]
  expect_equal(pl[["current_points"]][pl[["name"]] == "Mary Grace"], 220)
  expect_equal(pl[["current_points"]][pl[["name"]] == "Jill"], 198)
  expect_equal(sum(proj[["queens"]][["alive"]]), 9)
  expect_lt(file.size(out), 600 * 1024)
})
