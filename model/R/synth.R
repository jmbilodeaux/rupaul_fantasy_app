synthetic_truth <- function(noise = "gumbel", sigma_u = 0.5, beta = c(win_rate = 1.0, bottom_rate = -1.5)) {
  list(
    placement = list(features = names(beta), beta = as.list(beta), noise = noise, sigma_u = sigma_u),
    lipsync = list(ls_rate = 0, track = 3, eta = 0),
    mini = list(gamma = 1, lambda = 1),
    finale = list(a_eta = 2, b_win = 1),
    tiers = list(high_share = 0.2, low_share = 0.15)
  )
}

synthetic_state <- function(label, truth, n_queens, rules) {
  ids <- sprintf("%s|q%02d", label, seq_len(n_queens))
  st <- initial_state(ids, u = stats::rnorm(n_queens, 0, truth[["placement"]][["sigma_u"]]))
  st[["mini_lambda"]] <- truth[["mini"]][["lambda"]]
  st[["rates"]] <- purrr::map(unlist(rules[["noise_codes"]]), \(cd) rep(0.2, n_queens)) |>
    purrr::set_names(unlist(rules[["noise_codes"]]))
  st
}

synthetic_season <- function(label, truth, rules, n_queens = 12L, n_final = 4L, n_aired = NULL, noise = FALSE) {
  st <- synthetic_state(label, truth, n_queens, rules)
  n_ep <- n_queens - n_final
  schedule <- purrr::map(seq_len(n_ep), \(e) utils::modifyList(default_spec(e), list(noise = noise)))
  if (!is.null(n_aired)) schedule <- schedule[seq_len(n_aired)]
  sim <- sim_season(st, schedule, truth, rules)
  rows <- purrr::map_dfr(sim[["results"]], \(r) {
    tibble::tibble(
      season = label, episode = r[["episode"]], queen_id = r[["queen_id"]], contestant = r[["queen_id"]],
      placement = r[["placement"]], mini_win = as.integer(r[["codes"]][, "A"] > 0)
    )
  })
  fin <- sim[["finale"]]
  list(
    rows = rows,
    finales = tibble::tibble(
      season = label, queen_id = fin[["finalists"]], contestant = fin[["finalists"]],
      is_winner = fin[["finalists"]] == fin[["winner"]], is_mc = FALSE
    ),
    sim = sim, state = st, schedule = schedule
  )
}

synthetic_history <- function(n_seasons, truth, rules, prefix = "SYN", n_queens = 12L, n_final = 4L) {
  seasons <- purrr::map(seq_len(n_seasons), \(i) synthetic_season(sprintf("%s%03d", prefix, i), truth, rules, n_queens, n_final))
  list(
    rows = dplyr::bind_rows(purrr::map(seasons, "rows")),
    finales = dplyr::bind_rows(purrr::map(seasons, "finales")),
    seasons = seasons
  )
}

synthetic_bundle <- function(truth, rules, n_queens = 12L, n_aired = 4L, n_total = 12L, n_players = 6L) {
  s <- synthetic_season("FIX", truth, rules, n_queens, n_final = 4L, n_aired = n_aired, noise = TRUE)
  ids <- s[["state"]][["queen_id"]]
  code_names <- c("A", "B", "C", "D", "E", "F", "G")
  scores <- purrr::map_dfr(s[["sim"]][["results"]], \(r) {
    tibble::tibble(
      episode = r[["episode"]],
      queen_id = match(r[["queen_id"]], ids),
      codes = purrr::map(seq_along(r[["queen_id"]]), \(j) rep(code_names, times = r[["codes"]][j, ]))
    )
  }) |>
    dplyr::mutate(id = dplyr::row_number(), season_id = 1L, entered_at = sprintf("2026-03-%02dT12:00:00+00:00", episode), entered_by = NA_character_)
  alive_end <- s[["sim"]][["state"]][["alive"]]
  elim_ep <- purrr::map_int(seq_along(ids), \(j) {
    e <- s[["rows"]] |> dplyr::filter(queen_id == ids[j], placement == "ELIM") |> dplyr::pull(episode)
    if (length(e) == 0) NA_integer_ else as.integer(e)
  })
  queens <- tibble::tibble(
    id = seq_along(ids), season_id = 1L, name = sprintf("Queen %02d", seq_along(ids)),
    eliminated = !alive_end, eliminated_ep = elim_ep, sort_order = seq_along(ids)
  )
  picks <- purrr::map(seq_len(n_players), \(p) sort(sample(seq_along(ids), 5L)))
  players <- tibble::tibble(
    id = sprintf("00000000-0000-0000-0000-%012d", seq_len(n_players)),
    display_name = sprintf("Player %02d", seq_len(n_players)), is_admin = FALSE
  )
  subs <- tibble::tibble(
    id = seq_len(n_players), player_id = players[["id"]], season_id = 1L,
    queen_ids = picks, winner_pick = purrr::map_int(picks, \(q) sample(seq_along(ids), 1L)), league_id = 1L
  )
  pts <- unlist(rules[["points"]])
  list(
    seasons = tibble::tibble(
      id = 1L, name = "Synthetic", total_episodes = as.integer(n_total), aired_episodes = as.integer(n_aired),
      season_winner = NA_integer_, miss_congen = NA_integer_
    ),
    show_queens = queens, episode_queen_scores = scores, players = players, team_submissions = subs,
    episodes = tibble::tibble(id = seq_len(n_total), season_id = 1L, number = seq_len(n_total), aired = seq_len(n_total) <= n_aired),
    scoring_rules = tibble::tibble(code = names(pts), points = as.integer(pts)),
    league_scoring_rules = tibble::tibble(league_id = integer(), code = character(), points = integer())
  )
}
