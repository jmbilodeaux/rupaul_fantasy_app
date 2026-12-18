# Task: Build a simulation-based projection system for a RuPaul's Drag Race fantasy pool

## Context
I run a fantasy pool for RuPaul's Drag Race [season X / franchise]. Each player drafts a team of 5 queens and picks a season winner. Queens earn points each episode based on placement and bonus events. Rule: no two players may have the same (team, winner) combination; players can share a team if they pick different winners.

I want a model that projects queen and team outcomes by simulating seasons. Do NOT fit regressions directly on fantasy points per queen. Within an episode, outcomes are dependent: exactly one main-challenge winner, usually exactly one elimination, and eliminated queens score zero from then on. The architecture below is designed to respect those rules.

I work in R (tidyverse). Use R unless a step really needs something else, and ask before switching.

## Game rules (put ALL of these in `config/rules.yaml`, never hardcode)
- Placement points: WIN = [ ], HIGH = [ ], SAFE = [ ], LOW = [ ], BTM2 (survived lip sync) = [ ], ELIM = [ ]
- Bonus events and points: [mini-challenge win = ], [dance battle = ], [lip sync win = ], [other]
- Winner pick: correct pick worth [ ] points; winner [must / need not] be on the player's team
- Team size: 5; number of queens in the cast: [ ]
- Special episode formats (per-episode overrides): no elimination, double elimination, double win, returning queen, finale format

## Phase 1 — Data
1. Load historical results from the `dragracer` R package (contestants, episodes, and contestant-by-episode tables). Check which seasons it covers and report any that are missing.
2. For seasons missing from the package, and for the current season, use a manually maintained CSV at `data/manual/results.csv` with this schema:
   `season, franchise, episode, queen, placement, challenge_type, lip_sync_opponent, bonus_<event>` (one row per queen per episode).
   Create the template with a few example rows. Do NOT scrape or invent results. If data is missing, stop and tell me what's needed.
3. Harmonize placement labels to one ordinal factor: ELIM < BTM2 < LOW < SAFE < HIGH < WIN. Record how you mapped variant labels (e.g., "BTM", "RUNNER-UP", "Miss Congeniality", non-elimination episodes) and flag ambiguous rows for me rather than guessing.
4. Tag each episode with a `challenge_type` category: design, acting, comedy, Snatch Game, ball/runway, dance/performance, makeover, roast, rusical, other. Use existing data where available; otherwise produce a lookup table for me to review.
5. Write validation checks: exactly one WIN per standard episode, eliminations match the format, no queen appears after her elimination (except returning-queen formats).

## Phase 2 — Features (no leakage)
For each queen-episode row, compute features using ONLY episodes strictly before the current one:
- Cumulative win rate, high rate, bottom rate, lip sync record, episodes survived
- Past performance in the current episode's `challenge_type` (with shrinkage toward the queen's overall rate when n is small)
- Season context: franchise, regular vs. All Stars, cast size remaining
- Optional pre-season features: [age, prior competition experience, etc.]. Expect these to be weak; include only if they improve cross-validated performance.
Add a unit test that fails if any feature uses information from the current or later episodes.

## Phase 3 — Models
1. **Placement model.** Fit two candidates and compare:
   a. Cumulative-link mixed model: `ordinal::clmm(placement ~ features + challenge_type + (1 | queen))`
   b. Plackett–Luce model on per-episode partial rankings (`PlackettLuce` package), with tied placements (e.g., all SAFE) treated as ties
   Both models must produce a latent strength η for each queen in an upcoming episode.
2. **Lip sync model.** Logistic regression for which of the bottom two survives, using the difference in features (lip sync record, track record, strength).
3. **Bonus event models.** For each bonus event with a single winner, use a softmax over the remaining queens' predicted strengths for that event type. For events that can have multiple winners, use independent logistic models.
4. **Finale model.** Softmax over the finalists' strengths plus track-record terms. Keep it simple and document the assumption.
Report coefficients with uncertainty and clearly separate what the data shows from what is assumed.

## Phase 4 — Simulator
1. `sim_episode(state, episode_spec, models)`: draw latent performance as η + standard logistic noise, rank queens, assign WIN/HIGH/SAFE/LOW/BTM2 by rank, use the lip sync model to choose ELIM between the bottom two, draw bonus events, and apply any format overrides from `episode_spec`.
2. `sim_season(state, remaining_schedule, models)`: loop over episodes, removing eliminated queens and **updating track-record features inside each simulated season** so each simulated season stays internally consistent; then run the finale.
3. Propagate parameter uncertainty: before each simulated season, draw model parameters from their approximate posterior/sampling distribution (or use bootstrap refits) so projections aren't overconfident.
4. Run N = 10,000 simulations (configurable), parallelized with `furrr`, with a fixed seed. Store results in long format: `sim_id, episode, queen, placement, bonus_events, points`.
5. Unit tests: each simulated episode has exactly one winner and the correct number of eliminations; eliminated queens never score again; total points match the scoring config.

## Phase 5 — Validation
1. Leave-one-season-out cross-validation: fit on all other seasons, then simulate the held-out season as it would have looked before it aired, and again after episodes 3 and 6.
2. Metrics: log loss / ranked probability score on episode placements; Brier score and calibration plot for season-winner probabilities; Spearman correlation between projected and actual queen totals.
3. Baselines to beat: (a) uniform random, (b) track-record-only heuristic. Report whether the models beat these baselines and by how much, including uncertainty across folds. If they don't beat them, tell me directly.

## Phase 6 — Pool tools
1. Queen summary: expected points, SD, 10th/90th percentiles, P(win season), P(top 4), expected elimination episode.
2. Enumerate all C(n, 5) teams. For each team, compute the distribution of total points **summed within each simulation** (to keep correlations between teammates), and report mean, SD, and percentiles.
3. For each valid (team, winner) combination (respecting the winner-on-team rule from config), compute expected total score including the winner bonus.
4. Pool mode: given a CSV of combinations already taken by other players (`data/pool/entries.csv`), list available combinations ranked by (a) expected score and (b) the probability of finishing first in the pool, scored against the existing entries in the same simulated seasons. Enforce the uniqueness constraint.
5. In-season update: a single command that takes the latest episode results, refits or updates the models, re-simulates from the current state, and regenerates all outputs.

## Engineering requirements
- Use the `targets` pipeline and `renv` for reproducibility. Organize the project as `R/` (functions), `config/`, `data/raw`, `data/manual`, `data/pool`, `output/`, `tests/testthat/`.
- Pure functions; no global state in the simulator.
- Plots with ggplot2: queen point distributions, calibration curves, winner-probability trajectories across the season.
- A short `README.md` covering setup, how to add weekly results, and how to run each phase.

## How to work
- Do the phases in order. After each phase, stop and give me a short report: what you built, what the checks show, and any assumptions or data issues needing my input. Wait for my go-ahead before the next phase.
- Ask instead of guessing about rule interpretations or ambiguous historical data.
- Be direct about model limitations. Small sample sizes, format changes across seasons, and production/editing choices are real constraints; describe effects the data can't establish as hypotheses, not findings.