load_dragracer <- function() {
  if (!requireNamespace("dragracer", quietly = TRUE)) {
    stop("dragracer is not installed; run `pixi run install_dragracer`")
  }
  list(
    contep = dragracer::rpdr_contep,
    episodes = dragracer::rpdr_ep,
    contestants = dragracer::rpdr_contestants
  )
}

read_manual_results <- function(path) {
  if (!file.exists(path)) return(tibble::tibble())
  readr::read_csv(path, show_col_types = FALSE) |>
    dplyr::filter(season != "EXAMPLE")
}

harmonize_history <- function(contep, rules) {
  label_map <- unlist(rules[["label_map"]])
  levels_ord <- unlist(rules[["placement_levels"]])
  base <- contep |>
    dplyr::filter(participant == "1") |>
    dplyr::mutate(
      queen_id = stringr::str_c(season, contestant, sep = "|"),
      is_elim_row = eliminated == "1",
      mini_win = as.integer(minichalw == "1")
    )
  finale_rows <- base |> dplyr::filter(finale == 1)
  comp <- base |> dplyr::filter(finale != 1)
  mapped <- comp |>
    dplyr::mutate(
      placement = dplyr::case_when(
        is_elim_row & outcome %in% names(label_map) ~ "ELIM",
        !is_elim_row & outcome %in% names(label_map) ~ unname(label_map[outcome]),
        TRUE ~ NA_character_
      ),
      reason = dplyr::case_when(
        is.na(outcome) ~ "missing outcome",
        outcome %in% unlist(rules[["excluded_labels"]]) ~ "excluded label (non-standard competitive status)",
        is_elim_row & !outcome %in% names(label_map) ~ "elimination row with unmapped label",
        !outcome %in% names(label_map) ~ "unmapped label",
        TRUE ~ NA_character_
      )
    )
  ambiguous <- mapped |>
    dplyr::filter(is.na(placement)) |>
    dplyr::select(season, episode, contestant, outcome, eliminated, reason)
  rows <- mapped |>
    dplyr::filter(!is.na(placement)) |>
    dplyr::transmute(
      season, episode = as.integer(episode), queen_id, contestant,
      placement = factor(placement, levels = levels_ord, ordered = TRUE) |> as.character(),
      mini_win
    )
  finales <- finale_rows |>
    dplyr::filter(!is.na(outcome), !outcome %in% unlist(rules[["finale_nonfinalist_labels"]])) |>
    dplyr::transmute(
      season, queen_id, contestant, is_winner = rank == 1,
      is_mc = missc == "1"
    )
  mc <- base |>
    dplyr::filter(missc == "1") |>
    dplyr::distinct(season, queen_id, contestant)
  list(rows = rows, finales = finales, miss_congeniality = mc, ambiguous = ambiguous)
}

validate_history <- function(rows) {
  per_episode <- rows |>
    dplyr::group_by(season, episode) |>
    dplyr::summarise(
      n_queens = dplyr::n(),
      n_win = sum(placement == "WIN"),
      n_elim = sum(placement == "ELIM"),
      .groups = "drop"
    )
  after_elim <- rows |>
    dplyr::filter(placement == "ELIM") |>
    dplyr::select(season, queen_id, elim_episode = episode) |>
    dplyr::inner_join(rows, by = c("season", "queen_id"), relationship = "many-to-many") |>
    dplyr::filter(episode > elim_episode) |>
    dplyr::transmute(season, episode, queen_id, issue = "appears after elimination")
  dup <- rows |>
    dplyr::count(season, episode, queen_id) |>
    dplyr::filter(n > 1) |>
    dplyr::transmute(season, episode, queen_id, issue = "duplicate queen-episode row")
  ep_issues <- per_episode |>
    dplyr::filter(n_win != 1 | n_elim > 1) |>
    dplyr::transmute(
      season, episode, queen_id = NA_character_,
      issue = stringr::str_c("n_win=", n_win, " n_elim=", n_elim)
    )
  dplyr::bind_rows(ep_issues, after_elim, dup)
}

dragracer_coverage <- function(contep, episodes) {
  contep |>
    dplyr::filter(participant == "1") |>
    dplyr::group_by(season) |>
    dplyr::summarise(n_queens = dplyr::n_distinct(contestant), n_episodes = dplyr::n_distinct(episode), .groups = "drop")
}

history_for_fit <- function(harm) {
  elim_ep <- harm[["rows"]] |>
    dplyr::group_by(season, queen_id) |>
    dplyr::summarise(last_ep = max(episode), .groups = "drop")
  list(rows = harm[["rows"]], finales = harm[["finales"]], elim_ep = elim_ep)
}
