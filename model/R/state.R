bundle_tables <- function(season_id, league_ids) {
  list(
    seasons = list(select = "*", id = stringr::str_c("eq.", season_id)),
    show_queens = list(select = "*", season_id = stringr::str_c("eq.", season_id), order = "sort_order"),
    episode_queen_scores = list(select = "*", season_id = stringr::str_c("eq.", season_id), order = "id"),
    players = list(select = "*"),
    team_submissions = list(
      select = "*", season_id = stringr::str_c("eq.", season_id),
      league_id = stringr::str_c("in.(", stringr::str_c(league_ids, collapse = ","), ")")
    ),
    episodes = list(select = "*", season_id = stringr::str_c("eq.", season_id), order = "number"),
    scoring_rules = list(select = "*"),
    league_scoring_rules = list(select = "*")
  )
}

fetch_table <- function(name, query, sb) {
  req <- httr2::request(stringr::str_c(sb[["url"]], "/rest/v1/", name)) |>
    httr2::req_url_query(!!!query) |>
    httr2::req_headers(apikey = sb[["anon_key"]], Authorization = stringr::str_c("Bearer ", sb[["anon_key"]])) |>
    httr2::req_timeout(sb[["timeout_seconds"]]) |>
    httr2::req_retry(max_tries = 3)
  resp <- httr2::req_perform(req)
  jsonlite::fromJSON(httr2::resp_body_string(resp), simplifyVector = TRUE)
}

fetch_bundle <- function(cfg) {
  tables <- bundle_tables(cfg[["season_id"]], unlist(cfg[["league_ids"]]))
  purrr::imap(tables, \(q, nm) fetch_table(nm, q, cfg[["supabase"]]))
}

read_bundle <- function(path) {
  jsonlite::fromJSON(path, simplifyVector = TRUE)
}

write_bundle <- function(bundle, path) {
  dir.create(dirname(path), recursive = TRUE, showWarnings = FALSE)
  jsonlite::write_json(bundle, path, auto_unbox = TRUE, digits = NA, null = "null", na = "null", pretty = TRUE)
}

compute_input_stamp <- function(bundle, season_id) {
  env <- Sys.getenv("INPUT_STAMP", unset = "")
  if (nzchar(env)) return(env)
  scores <- bundle[["episode_queen_scores"]]
  max_entered <- if (nrow(scores) == 0) "" else max(scores[["entered_at"]])
  stringr::str_c(
    nrow(scores), max_entered, sum(bundle[["show_queens"]][["eliminated"]]),
    bundle[["seasons"]][["aired_episodes"]][1],
    sep = ":"
  )
}

league_points <- function(bundle, league_id, rules) {
  base <- unlist(rules[["points"]])
  sr <- bundle[["scoring_rules"]]
  if (is.data.frame(sr) && nrow(sr) > 0) base[sr[["code"]]] <- sr[["points"]]
  lr <- bundle[["league_scoring_rules"]]
  if (is.data.frame(lr) && nrow(lr) > 0) {
    lr <- lr[lr[["league_id"]] == league_id, , drop = FALSE]
    if (nrow(lr) > 0) base[lr[["code"]]] <- lr[["points"]]
  }
  base
}

scores_long <- function(bundle) {
  s <- bundle[["episode_queen_scores"]]
  if (!is.data.frame(s) || nrow(s) == 0) {
    return(tibble::tibble(episode = integer(), queen_id = integer(), code = character()))
  }
  tibble::tibble(episode = s[["episode"]], queen_id = s[["queen_id"]], codes = s[["codes"]]) |>
    tidyr::unnest_longer(codes, values_to = "code", keep_empty = TRUE) |>
    dplyr::mutate(code = dplyr::coalesce(code, NA_character_))
}

queen_cells <- function(bundle, rules) {
  q <- tibble::as_tibble(bundle[["show_queens"]])
  aired <- bundle[["seasons"]][["aired_episodes"]][1]
  sc <- scores_long(bundle)
  entered <- sc |> dplyr::distinct(episode, queen_id) |> dplyr::mutate(entered = TRUE)
  surv_codes <- unlist(rules[["live_state"]][["codes_survival"]])
  per <- sc |>
    dplyr::group_by(episode, queen_id) |>
    dplyr::summarise(
      has_surv = any(code %in% surv_codes),
      n_d = sum(code == "D", na.rm = TRUE),
      .groups = "drop"
    )
  cells <- tidyr::expand_grid(episode = seq_len(aired), queen_id = q[["id"]]) |>
    dplyr::left_join(dplyr::select(q, queen_id = id, eliminated, eliminated_ep), by = "queen_id") |>
    dplyr::mutate(present = is.na(eliminated_ep) | episode <= eliminated_ep) |>
    dplyr::filter(present) |>
    dplyr::left_join(entered, by = c("episode", "queen_id")) |>
    dplyr::left_join(per, by = c("episode", "queen_id")) |>
    dplyr::mutate(
      entered = dplyr::coalesce(entered, FALSE),
      has_surv = dplyr::coalesce(has_surv, FALSE),
      n_d = dplyr::coalesce(n_d, 0L)
    )
  share <- cells |>
    dplyr::group_by(episode) |>
    dplyr::summarise(entry_share = mean(entered), .groups = "drop") |>
    dplyr::mutate(partial = entry_share < rules[["live_state"]][["min_entry_share"]])
  cells |>
    dplyr::left_join(share, by = "episode") |>
    dplyr::mutate(
      competed = entered | !partial,
      is_elim_ep = !is.na(eliminated_ep) & episode == eliminated_ep,
      is_bottom = competed & (!has_surv | is_elim_ep) & n_d == 0
    )
}

noise_posterior <- function(bundle, cells, rules) {
  aired <- bundle[["seasons"]][["aired_episodes"]][1]
  win <- rules[["noise_events"]]
  eps <- seq.int(max(1L, aired - win[["window_episodes"]] + 1L), max(aired, 1L))
  sc <- scores_long(bundle)
  q_ids <- bundle[["show_queens"]][["id"]]
  windowed <- cells |> dplyr::filter(competed, episode %in% eps)
  purrr::map(unlist(rules[["noise_codes"]]), \(cd) {
    ev <- sc |>
      dplyr::filter(code == cd, episode %in% eps) |>
      dplyr::count(queen_id, name = "ev")
    d <- tibble::tibble(queen_id = q_ids) |>
      dplyr::left_join(dplyr::count(windowed, queen_id, name = "cells"), by = "queen_id") |>
      dplyr::left_join(ev, by = "queen_id") |>
      dplyr::mutate(cells = dplyr::coalesce(cells, 0L), ev = dplyr::coalesce(ev, 0L))
    pooled <- (sum(d[["ev"]]) + win[["floor_events"]]) / (sum(d[["cells"]]) + 1)
    kappa <- win[["prior_weight_episodes"]]
    list(shape = pooled * kappa + d[["ev"]], rate = kappa + d[["cells"]])
  }) |>
    purrr::set_names(unlist(rules[["noise_codes"]]))
}

build_model_state <- function(bundle, rules) {
  q <- tibble::as_tibble(bundle[["show_queens"]])
  cells <- queen_cells(bundle, rules)
  agg <- cells |>
    dplyr::filter(competed) |>
    dplyr::group_by(queen_id) |>
    dplyr::summarise(wins = sum(n_d), bottoms = sum(is_bottom), n = dplyr::n(), .groups = "drop")
  d <- tibble::tibble(queen_id = q[["id"]]) |>
    dplyr::left_join(agg, by = "queen_id") |>
    dplyr::mutate(dplyr::across(c(wins, bottoms, n), \(v) dplyr::coalesce(as.numeric(v), 0)))
  st <- initial_state(q[["id"]])
  st[["alive"]] <- !q[["eliminated"]]
  st[["wins"]] <- d[["wins"]]
  st[["bottoms"]] <- d[["bottoms"]]
  st[["n_eps"]] <- d[["n"]]
  st[["n_bottom_den"]] <- d[["n"]]
  sc <- scores_long(bundle)
  k <- rules[["mini_challenge"]][["prior_weight_episodes"]]
  n_a <- sum(sc[["code"]] == rules[["mini_challenge"]][["code"]], na.rm = TRUE)
  aired <- bundle[["seasons"]][["aired_episodes"]][1]
  st[["mini_lambda"]] <- (rules[["mini_challenge"]][["prior_rate"]] * k + n_a) / (k + aired)
  st[["rate_post"]] <- noise_posterior(bundle, cells, rules)
  st[["rates"]] <- purrr::map(st[["rate_post"]], \(p) p[["shape"]] / p[["rate"]])
  list(state = st, cells = cells, queens = q, aired = aired,
       total = bundle[["seasons"]][["total_episodes"]][1])
}

build_teams <- function(bundle, league_id, rules) {
  ts <- tibble::as_tibble(bundle[["team_submissions"]])
  ts <- ts[ts[["league_id"]] == league_id, ]
  pl <- tibble::as_tibble(bundle[["players"]]) |> dplyr::select(player_id = id, name = display_name)
  qids <- bundle[["show_queens"]][["id"]]
  pts <- league_points(bundle, league_id, rules)
  sc <- scores_long(bundle) |>
    dplyr::mutate(points = dplyr::coalesce(unname(pts[code]), 0))
  totals <- sc |> dplyr::group_by(queen_id) |> dplyr::summarise(total = sum(points), .groups = "drop")
  tibble::tibble(player_id = ts[["player_id"]], queen_ids = ts[["queen_ids"]], pick = ts[["winner_pick"]]) |>
    dplyr::inner_join(pl, by = "player_id") |>
    dplyr::arrange(name) |>
    dplyr::mutate(
      current_points = purrr::map_dbl(queen_ids, \(ids) sum(totals[["total"]][match(ids, totals[["queen_id"]])], na.rm = TRUE)),
      member = purrr::map(queen_ids, \(ids) as.numeric(qids %in% ids))
    ) |>
    dplyr::select(player_id, name, queen_ids, pick, current_points, member)
}
