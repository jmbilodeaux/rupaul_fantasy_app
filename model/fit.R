suppressPackageStartupMessages({
  library(dplyr)
  library(purrr)
  library(tidyr)
  library(readr)
  library(stringr)
  library(tibble)
})
root <- (\() {
  args <- commandArgs(trailingOnly = FALSE)
  file_arg <- sub("^--file=", "", args[grepl("^--file=", args)])
  if (length(file_arg)) normalizePath(file.path(dirname(file_arg), "..")) else getwd()
})()
source(file.path(root, "model", "R", "load_all.R"))
source_model(root)

conf <- load_config(root)
cfg <- conf[["cfg"]]
rules <- conf[["rules"]]
fit_cfg <- cfg[["fit"]]
set.seed(fit_cfg[["seed"]])
out_dir <- file.path(root, cfg[["paths"]][["output_dir"]])
fit_dir <- file.path(root, cfg[["paths"]][["fit_dir"]])
dir.create(out_dir, showWarnings = FALSE, recursive = TRUE)
dir.create(fit_dir, showWarnings = FALSE, recursive = TRUE)

dr <- load_dragracer()
harm <- harmonize_history(dr[["contep"]], rules)
history <- history_for_fit(harm)
coverage <- dragracer_coverage(dr[["contep"]], dr[["episodes"]])
issues <- validate_history(harm[["rows"]])
write_csv(harm[["ambiguous"]], file.path(root, cfg[["paths"]][["ambiguous_rows"]]))
write_csv(issues, file.path(root, cfg[["paths"]][["validation_issues"]]))
write_csv(coverage, file.path(out_dir, "dragracer_coverage.csv"))
message("dragracer seasons: ", str_c(coverage[["season"]], collapse = ","))
message("rows used: ", nrow(harm[["rows"]]), "; ambiguous/excluded rows flagged: ", nrow(harm[["ambiguous"]]))

t_cv <- system.time(cv <- loso_validate(history, rules, cfg))
message("loso validation seconds: ", round(t_cv[["elapsed"]]))
summary_tbl <- summarise_cv(cv)
paired <- paired_vs_baseline(cv)
write_csv(summary_tbl, file.path(out_dir, "loso_metrics.csv"))
write_csv(paired, file.path(out_dir, "loso_vs_baselines.csv"))
write_csv(cv[["scores"]], file.path(out_dir, "loso_fold_scores.csv"))
calib <- calibration_table(cv[["calib"]], unlist(rules[["calibration_breaks"]]))
write_csv(calib, file.path(out_dir, "calibration_table.csv"))
plot_calibration(calib, file.path(out_dir, "calibration_winner.png"))

ep_score <- summary_tbl |>
  filter(metric %in% c("ll_win", "ll_elim"), model %in% c("clmm", "pl")) |>
  group_by(model) |>
  summarise(score = sum(mean), .groups = "drop") |>
  arrange(score)
selected <- if (nrow(ep_score) > 0) ep_score[["model"]][1] else "clmm"
message("episode log-loss (win+elim) by model: ", str_c(ep_score[["model"]], round(ep_score[["score"]], 4), collapse = " / "))
message("selected placement model: ", selected)

bundle <- fit_bundle(history, rules)
n_draws <- fit_cfg[["n_param_draws"]]
rd <- \(x) round(x, 5)
walk(c("clmm", "pl"), \(ty) {
  p <- bundle[["placement"]][[ty]]
  a <- bundle[["aux"]][[ty]]
  dp <- placement_draw_params(bundle, ty, n_draws)
  draws <- list(
    beta = rd(do.call(rbind, map(dp, \(d) unlist(d[["placement"]][["beta"]])[p[["features"]]]))),
    lipsync = rd(do.call(rbind, map(dp, \(d) unlist(d[["lipsync"]])))),
    mini_gamma = rd(map_dbl(dp, \(d) d[["mini"]][["gamma"]])),
    finale = rd(do.call(rbind, map(dp, \(d) c(d[["finale"]][["a_eta"]], d[["finale"]][["b_win"]]))))
  )
  write_json_file(list(
    type = ty, features = p[["features"]], beta = p[["beta"]], sigma_u = p[["sigma_u"]],
    thresholds = p[["thresholds"]], noise = p[["noise"]], lipsync = a[["lipsync"]][["coef"]],
    mini_gamma = a[["mini"]][["gamma"]], mini_lambda = a[["mini"]][["lambda"]],
    finale = list(a_eta = a[["finale"]][["a_eta"]], b_win = a[["finale"]][["b_win"]]),
    tiers = a[["tiers"]], draws = draws
  ), file.path(fit_dir, str_c("params_", ty, ".json")))
})

coef_tbl <- map_dfr(c("clmm", "pl"), \(ty) {
  p <- bundle[["placement"]][[ty]]
  a <- bundle[["aux"]][[ty]]
  tibble(
    model = ty,
    term = c(p[["features"]], str_c("lipsync_", names(a[["lipsync"]][["coef"]])), "mini_gamma", "finale_a_eta", "finale_b_win"),
    estimate = c(unlist(p[["beta"]]), unlist(a[["lipsync"]][["coef"]]), a[["mini"]][["gamma"]], a[["finale"]][["a_eta"]], a[["finale"]][["b_win"]]),
    se = c(sqrt(diag(p[["vcov"]])), sqrt(diag(a[["lipsync"]][["vcov"]])), sqrt(a[["mini"]][["var"]]), sqrt(diag(a[["finale"]][["vcov"]])))
  )
})
write_csv(coef_tbl, file.path(out_dir, "coefficients.csv"))
write_json_file(list(
  selected_placement_model = selected, episode_logloss = ep_score, n_training_rows = bundle[["n_rows"]],
  dragracer_seasons = coverage[["season"]], clmm_sigma_u = bundle[["placement"]][["clmm"]][["sigma_u"]],
  n_param_draws = n_draws, fitted_at = format(Sys.time(), "%Y-%m-%dT%H:%M:%SZ", tz = "UTC")
), file.path(fit_dir, "meta.json"))
print(coef_tbl)
print(summary_tbl, n = 60)
print(paired, n = 40)
