linear_predictor <- function(feats, params, state) {
  beta <- params[["placement"]][["beta"]]
  names(beta) |>
    purrr::map(\(nm) beta[[nm]] * feats[[nm]]) |>
    purrr::reduce(`+`) |>
    (\(x) x + state[["u"]])()
}

placement_noise <- function(n, kind) {
  if (identical(kind, "gumbel")) rgumbel(n) else stats::rlogis(n)
}

tier_sizes <- function(m, spec, tiers) {
  n_elim <- spec[["n_elim"]]
  n_bot <- min(if (n_elim > 0) n_elim + 1L else 2L, m)
  n_win <- max(0L, min(spec[["n_win"]], m - n_bot))
  remaining <- m - n_win - n_bot
  n_low <- if (m >= 5) max(1L, round(tiers[["low_share"]] * m)) else 0L
  n_low <- min(as.integer(n_low), remaining)
  n_high <- if (m >= 6) max(1L, round(tiers[["high_share"]] * m)) else 0L
  n_high <- min(as.integer(n_high), remaining - n_low)
  c(WIN = n_win, HIGH = n_high, SAFE = remaining - n_low - n_high, LOW = n_low, BTM2 = n_bot)
}

lipsync_score <- function(feats, eta, coef) {
  coef[["ls_rate"]] * feats[["ls_rate"]] + coef[["track"]] * feats[["track"]] + coef[["eta"]] * eta
}

pick_eliminated <- function(score, n_elim) {
  remaining <- seq_along(score)
  out <- integer(0)
  while (length(out) < n_elim && length(remaining) > 0) {
    w <- exp(-(score[remaining] - min(score[remaining])))
    pick <- remaining[sample.int(length(remaining), 1L, prob = w)]
    out <- c(out, pick)
    remaining <- setdiff(remaining, pick)
  }
  out
}

default_spec <- function(episode, n_elim = 1L, n_win = 1L) {
  list(episode = episode, kind = "standard", n_win = n_win, n_elim = n_elim, mini = TRUE,
       noise = TRUE, returning = NULL)
}

sim_episode <- function(state, spec, params, rules) {
  returning <- spec[["returning"]]
  spec <- utils::modifyList(default_spec(spec[["episode"]]), spec[names(spec) != "returning"])
  alive <- state[["alive"]] | (state[["queen_id"]] %in% returning)
  idx <- which(alive)
  m <- length(idx)
  feats <- state_features(state, rules[["feature_shrink"]])
  eta <- linear_predictor(feats, params, state)
  perf <- eta[idx] + placement_noise(m, params[["placement"]][["noise"]])
  sizes <- tier_sizes(m, spec, params[["tiers"]])
  rank_labels <- rep(names(sizes), times = sizes)
  labels <- character(m)
  labels[order(perf, decreasing = TRUE)] <- rank_labels

  bottom_pos <- which(labels == "BTM2")
  elim_pos <- integer(0)
  if (spec[["n_elim"]] > 0 && length(bottom_pos) > 0) {
    ls_feats <- purrr::map(feats, \(f) f[idx][bottom_pos])
    score <- lipsync_score(ls_feats, eta[idx][bottom_pos], params[["lipsync"]])
    elim_pos <- bottom_pos[pick_eliminated(score, spec[["n_elim"]])]
    labels[elim_pos] <- "ELIM"
  }

  code_names <- c("A", "B", "C", "D", "E", "F", "G")
  codes <- matrix(0L, nrow = m, ncol = length(code_names), dimnames = list(NULL, code_names))
  codes[, "D"] <- as.integer(labels == "WIN")
  codes[, "B"] <- as.integer(stats::runif(m) < unlist(rules[["placement_to_codes"]][["b_prob"]])[labels])
  if (spec[["mini"]] && m > 0) {
    n_a <- min(stats::rpois(1L, state[["mini_lambda"]]), m)
    if (n_a > 0) {
      winners <- sample.int(m, n_a, prob = softmax(params[["mini"]][["gamma"]] * eta[idx]))
      codes[winners, "A"] <- 1L
    }
  }
  if (spec[["noise"]]) {
    purrr::walk(unlist(rules[["noise_codes"]]), \(cd) {
      codes[, cd] <<- stats::rpois(m, state[["rates"]][[cd]][idx])
    })
  }
  pts <- as.vector(codes %*% unlist(rules[["points"]])[code_names])

  is_bot <- labels %in% c("LOW", "BTM2", "ELIM")
  is_ls <- labels %in% c("BTM2", "ELIM") & spec[["n_elim"]] > 0
  new_state <- state
  new_state[["alive"]][idx] <- TRUE
  new_state[["alive"]][idx[elim_pos]] <- FALSE
  new_state[["wins"]][idx] <- state[["wins"]][idx] + (labels == "WIN")
  new_state[["bottoms"]][idx] <- state[["bottoms"]][idx] + is_bot
  new_state[["n_eps"]][idx] <- state[["n_eps"]][idx] + 1
  new_state[["n_bottom_den"]][idx] <- state[["n_bottom_den"]][idx] + 1
  new_state[["ls_n"]][idx] <- state[["ls_n"]][idx] + is_ls
  new_state[["ls_wins"]][idx] <- state[["ls_wins"]][idx] + (is_ls & labels == "BTM2")

  list(
    state = new_state,
    result = list(
      episode = spec[["episode"]], queen_id = state[["queen_id"]][idx], placement = labels,
      points = pts, codes = codes
    )
  )
}

sim_finale <- function(state, params, rules, known_winner = NULL, known_mc = NULL) {
  idx <- which(state[["alive"]])
  feats <- state_features(state, rules[["feature_shrink"]])
  eta <- linear_predictor(feats, params, state)
  score <- params[["finale"]][["a_eta"]] * eta[idx] + params[["finale"]][["b_win"]] * feats[["win_rate"]][idx]
  ids <- state[["queen_id"]][idx]
  order_ids <- integer(0)
  remaining <- seq_along(idx)
  if (!is.null(known_winner) && known_winner %in% ids) {
    first <- match(known_winner, ids)
    order_ids <- ids[first]
    remaining <- setdiff(remaining, first)
  }
  while (length(remaining) > 0) {
    pick <- remaining[sample.int(length(remaining), 1L, prob = softmax(score[remaining]))]
    order_ids <- c(order_ids, ids[pick])
    remaining <- setdiff(remaining, pick)
  }
  winner <- order_ids[1]
  mc <- known_mc
  if (is.null(mc)) {
    pool <- setdiff(state[["queen_id"]], winner)
    mc <- pool[sample.int(length(pool), 1L)]
  }
  list(finalists = ids, order = order_ids, winner = winner, miss_congeniality = mc)
}

build_schedule <- function(state, aired, total, rules) {
  if (total - 1L < aired + 1L) return(list())
  regular <- seq.int(aired + 1L, total - 1L)
  n_reg <- length(regular)
  n_needed <- max(0L, sum(state[["alive"]]) - rules[["schedule"]][["n_finalists"]])
  base <- n_needed %/% n_reg
  extra <- n_needed %% n_reg
  counts <- base + c(rep(0L, n_reg - extra), rep(1L, extra))
  purrr::map2(regular, counts, \(ep, k) default_spec(ep, n_elim = as.integer(k)))
}

sim_season <- function(state, schedule, params, rules, known = list()) {
  step <- function(acc, spec) {
    out <- sim_episode(acc[["state"]], spec, params, rules)
    list(state = out[["state"]], results = c(acc[["results"]], list(out[["result"]])))
  }
  end <- purrr::reduce(schedule, step, .init = list(state = state, results = list()))
  fin <- sim_finale(end[["state"]], params, rules, known[["winner"]], known[["miss_congeniality"]])
  ids <- state[["queen_id"]]
  episodic <- purrr::map(end[["results"]], \(r) {
    v <- numeric(length(ids))
    v[match(r[["queen_id"]], ids)] <- r[["points"]]
    v
  }) |>
    purrr::reduce(`+`, .init = numeric(length(ids)))
  code_names <- c("A", "B", "C", "D", "E", "F", "G")
  counts <- purrr::map(end[["results"]], \(r) {
    m <- matrix(0, nrow = length(ids), ncol = length(code_names), dimnames = list(NULL, code_names))
    m[match(r[["queen_id"]], ids), ] <- r[["codes"]]
    m
  }) |>
    purrr::reduce(`+`, .init = matrix(0, nrow = length(ids), ncol = length(code_names), dimnames = list(NULL, code_names)))
  list(
    state = end[["state"]], results = end[["results"]], episodic_points = episodic,
    code_counts = counts, finale = fin
  )
}

season_bonus_points <- function(sim, state, rules) {
  pts <- unlist(rules[["points"]])
  ids <- state[["queen_id"]]
  fin <- sim[["finale"]]
  pts[["K"]] * (ids %in% fin[["finalists"]]) +
    pts[["I"]] * (ids == fin[["winner"]]) +
    pts[["J"]] * (ids == fin[["miss_congeniality"]])
}

pick_draw <- function(draws, i) draws[[((i - 1L) %% length(draws)) + 1L]]
