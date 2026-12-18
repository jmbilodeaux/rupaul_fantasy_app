features_from_counts <- function(wins, bottoms, n, n_bottom, ls_wins, ls_n, shrink) {
  win_rate <- shrink_rate(wins, n, shrink[["prior_win"]], shrink[["k"]])
  bottom_rate <- shrink_rate(bottoms, n_bottom, shrink[["prior_bottom"]], shrink[["k"]])
  list(
    win_rate = win_rate,
    bottom_rate = bottom_rate,
    ls_rate = shrink_rate(ls_wins, ls_n, shrink[["prior_lipsync"]], shrink[["lipsync_k"]]),
    track = win_rate - bottom_rate
  )
}

state_features <- function(state, shrink) {
  features_from_counts(
    state[["wins"]], state[["bottoms"]], state[["n_eps"]], state[["n_bottom_den"]],
    state[["ls_wins"]], state[["ls_n"]], shrink
  )
}

build_features <- function(rows, shrink) {
  rows |>
    dplyr::arrange(season, queen_id, episode) |>
    dplyr::group_by(season, queen_id) |>
    dplyr::mutate(
      is_win = as.integer(placement == "WIN"),
      is_bottom = as.integer(placement %in% c("LOW", "BTM2", "ELIM")),
      is_ls = as.integer(placement %in% c("BTM2", "ELIM")),
      is_ls_win = as.integer(placement == "BTM2"),
      prior_n = dplyr::row_number() - 1L,
      prior_wins = dplyr::lag(cumsum(is_win), default = 0L),
      prior_bottoms = dplyr::lag(cumsum(is_bottom), default = 0L),
      prior_ls_n = dplyr::lag(cumsum(is_ls), default = 0L),
      prior_ls_wins = dplyr::lag(cumsum(is_ls_win), default = 0L)
    ) |>
    dplyr::ungroup() |>
    dplyr::mutate(
      win_rate = shrink_rate(prior_wins, prior_n, shrink[["prior_win"]], shrink[["k"]]),
      bottom_rate = shrink_rate(prior_bottoms, prior_n, shrink[["prior_bottom"]], shrink[["k"]]),
      ls_rate = shrink_rate(prior_ls_wins, prior_ls_n, shrink[["prior_lipsync"]], shrink[["lipsync_k"]]),
      track = win_rate - bottom_rate
    ) |>
    dplyr::select(-is_win, -is_bottom, -is_ls, -is_ls_win)
}

initial_state <- function(queen_ids, u = rep(0, length(queen_ids))) {
  n <- length(queen_ids)
  list(
    queen_id = queen_ids,
    alive = rep(TRUE, n),
    wins = numeric(n),
    bottoms = numeric(n),
    n_eps = numeric(n),
    n_bottom_den = numeric(n),
    ls_wins = numeric(n),
    ls_n = numeric(n),
    u = u
  )
}
