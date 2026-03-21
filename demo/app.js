// ============================================================
// app.js — Drag Race Fantasy League Demo
// ============================================================

// ── App State ─────────────────────────────────────────────────
let state = {
  currentTab:     'leaderboard',
  viewingPlayer:  4,        // default: Jill (the app owner)
  expandedEp:     null,
  adminModal:     false,
  teamsFilter:    null,     // queen ID to filter teams by, or null for all
  pendingCodes:   {},
  editingEpisode: null,     // episode number being edited, or null for new
  queens: [],  // populated in init() after data loads
  leagueSession:  null,     // { leagueId, seasonId, leagueName } once joined
  showMeatball:   false,    // meatball menu open state
};

// ── Core Helpers ──────────────────────────────────────────────

function getQueen(id) {
  return state.queens.find(q => q.id === id);
}

function getActiveQueens() {
  return state.queens.filter(q => !q.eliminated);
}

// Calculate a queen's total points across all aired episodes
function queenTotal(queen) {
  return Object.values(queen.episodePoints).reduce((s, v) => s + v, 0);
}

// Calculate a league player's total = sum of their 5 queens' totals
function playerTotal(player) {
  return player.team.reduce((sum, qid) => {
    const q = getQueen(qid);
    return sum + (q ? queenTotal(q) : 0);
  }, 0);
}

// Ranked league players (highest score first)
function getRankedPlayers() {
  return [...LEAGUE_PLAYERS]
    .map(p => ({ ...p, total: playerTotal(p) }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}

function getPlayerRank(playerId) {
  const ranked = getRankedPlayers();
  const player = ranked.find(p => p.id === playerId);
  if (!player) return ranked.length;
  return ranked.filter(p => p.total > player.total).length + 1;
}

// Team uniqueness rule: same queens + same winner = duplicate (not allowed).
// Same queens but different winner = allowed.
function isExactDuplicateTeam(queensArray, winnerId, excludePlayerId) {
  const sortedNew = [...queensArray].sort((a, b) => a - b).join(',');
  return LEAGUE_PLAYERS.some(p => {
    if (p.id === excludePlayerId) return false;
    const sortedExisting = [...p.team].sort((a, b) => a - b).join(',');
    return sortedExisting === sortedNew && p.pickedWinner === winnerId;
  });
}

function getPotWinning(rank) {
  const { first, second, third } = SEASON_CONFIG.potSplit;
  const splits = [first, second, third];
  return rank <= 3 ? Math.round(SEASON_CONFIG.totalPot * splits[rank - 1]) : 0;
}

// Parse a code string like "E,E,D,B" into { E:2, D:1, B:1 }
function parseCodes(codeStr) {
  if (!codeStr) return {};
  const counts = {};
  codeStr.split(',').map(c => c.trim()).filter(c => SCORING_RULES[c]).forEach(c => {
    counts[c] = (counts[c] || 0) + 1;
  });
  return counts;
}

// Render code chips for display (in episode breakdown)
function renderCodeChips(codeStr) {
  if (!codeStr) return '<span class="code-chip">—</span>';
  const counts = parseCodes(codeStr);
  return Object.entries(counts).map(([code, count]) => {
    const rule = SCORING_RULES[code];
    const pts  = rule.points * count;
    const cls  = ['H','I','J','K','D'].includes(code) ? 'big'
               : rule.points > 0 ? 'pos' : 'neg';
    const shortLabel = rule.shortLabel || rule.label.split(/[\s\/]/).slice(0,2).join(' ');
    const label = count > 1 ? `${shortLabel}×${count} (${pts>0?'+':''}${pts})` : `${shortLabel} (${pts>0?'+':''}${pts})`;
    return `<span class="code-chip ${cls}">${label}</span>`;
  }).join('');
}

function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 2400);
}

// ── Screen: Leaderboard ───────────────────────────────────────
function renderLeaderboard() {
  const ranked = getRankedPlayers();
  const cfg    = SEASON_CONFIG;
  const pct    = Math.round((cfg.airedEpisodes / cfg.totalEpisodes) * 100);
  const activeCount = getActiveQueens().length;

  document.getElementById('screen-leaderboard').innerHTML = `
    <div class="screen-header">
      <div class="header-title">🏁 Leaderboard</div>
      <div class="header-sub">${cfg.name} · Ep ${cfg.airedEpisodes}/${cfg.totalEpisodes} · ${activeCount} queens remaining</div>
      <div class="progress-wrap">
        <div class="progress-bg"><div class="progress-fill" style="width:${pct}%"></div></div>
        <div class="progress-label">${cfg.totalEpisodes - cfg.airedEpisodes} episodes remaining</div>
      </div>
    </div>

    <div class="pot-card">
      <div class="pot-left">
        <div class="pot-label">💰 Season Pot</div>
        <div class="pot-amount">$${cfg.totalPot}</div>
        <div class="pot-meta">${LEAGUE_PLAYERS.length} players × $${cfg.potPerPlayer}</div>
      </div>
      <div class="pot-splits">
        <div class="pot-split-row">🥇 $${getPotWinning(1)}</div>
        <div class="pot-split-row">🥈 $${getPotWinning(2)}</div>
        <div class="pot-split-row">🥉 $${getPotWinning(3)}</div>
      </div>
    </div>

    <div class="section-label">STANDINGS · ${LEAGUE_PLAYERS.length} PLAYERS</div>

    ${ranked.map((p) => {
      const rank = ranked.filter(r => r.total > p.total).length + 1;
      const top  = rank <= 3;
      const medal = rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : rank;
      return `
        <div class="player-row ${top ? 'top3' : ''}"
             onclick="selectPlayer(${p.id}); switchTab('myteam')">
          <div class="rank-chip ${top ? 'rank-' + rank : 'rank-n'}">${medal}</div>
          <div class="row-info">
            <div class="row-name">${p.name}</div>
            <div class="row-sub">
              ${top
                ? `<span class="winnings-tag">💰 $${getPotWinning(rank)} projected</span>`
                : `${p.team.filter(qid => !getQueen(qid)?.eliminated).length}/5 queens still in`}
            </div>
          </div>
          <div class="row-score ${top ? 'top' : ''}">${p.total}</div>
        </div>
      `;
    }).join('')}
    <div style="height:20px"></div>
  `;
}

// ── Screen: My Team ───────────────────────────────────────────
function renderMyTeam() {
  const player = LEAGUE_PLAYERS.find(p => p.id === state.viewingPlayer);
  const total  = playerTotal(player);
  const rank   = getPlayerRank(player.id);
  const ranked = getRankedPlayers();

  // Queen cards
  const queensHtml = player.team.map(qid => {
    const queen     = getQueen(qid);
    if (!queen) return '';
    const qTotal    = queenTotal(queen);
    const isWinner  = player.pickedWinner === qid;
    const initials  = queen.name.split(' ').map(w => w[0]).join('').slice(0, 2);
    const elim      = queen.eliminated;

    return `
      <div class="queen-card ${isWinner ? 'winner-pick' : ''} ${elim ? 'eliminated' : ''}">
        <div class="queen-dot" style="background:${queen.color}">${initials}</div>
        <div class="queen-info">
          <div class="queen-name">${queen.name}</div>
          <div class="queen-status ${elim ? 'out' : 'active'}">
            ${elim ? `❌ Eliminated Ep ${queen.eliminatedEp}` : '✅ Still competing'}
          </div>
          ${isWinner ? '<div class="queen-crown">👑 Your winner pick</div>' : ''}
        </div>
        <div class="queen-pts">${qTotal > 0 ? '+' : ''}${qTotal}</div>
      </div>
    `;
  }).join('');

  // Episode-by-episode breakdown: one row per episode, columns per queen
  const airedEps = Object.keys(player.team[0] ? getQueen(player.team[0])?.episodePoints || {} : {})
    .map(Number).sort((a, b) => a - b).filter(ep => ep <= SEASON_CONFIG.airedEpisodes);

  const epRows = airedEps.map(ep => {
    let epTotal = 0;
    const queenCells = player.team.map(qid => {
      const q   = getQueen(qid);
      const pts = q?.episodePoints[ep] ?? 0;
      epTotal  += pts;
      const codes = q?.episodeCodes[ep] || '';
      return `<div class="ep-cell">
        <div class="ep-cell-chips">${renderCodeChips(codes)}</div>
        <div class="ep-cell-pts ${pts > 0 ? 'pos' : pts < 0 ? 'neg' : 'zero'}">${pts > 0 ? '+' : ''}${pts}</div>
      </div>`;
    }).join('');

    return `
      <div class="ep-row">
        <div class="ep-num">Ep ${ep}</div>
        <div class="ep-queen-cells">${queenCells}</div>
        <div class="ep-pts ${epTotal > 0 ? 'pos' : epTotal < 0 ? 'neg' : 'zero'}">${epTotal > 0 ? '+' : ''}${epTotal}</div>
      </div>
    `;
  }).join('');

  // Queen name headers
  const queenHeaders = player.team.map(qid => {
    const q = getQueen(qid);
    if (!q) return '';
    const initials = q.name.split(' ').map(w => w[0]).join('').slice(0, 2);
    return `<div class="ep-queen-header" title="${q.name}">
      <span class="q-dot-sm" style="background:${q.color}">${initials}</span>
    </div>`;
  }).join('');

  document.getElementById('screen-myteam').innerHTML = `
    <div class="team-player-header">
      <div class="header-sub" style="margin-bottom:4px">Viewing as</div>
      <div class="header-title">${player.name}</div>
      <div class="team-total-row" style="margin-top:12px">
        <div>
          <div class="team-total-label">Total Points</div>
          <div class="team-total-pts">${total}</div>
        </div>
        <div style="text-align:right">
          <div class="team-total-label">Current Rank</div>
          <div class="team-rank-tag">${rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : '#' + rank} of ${LEAGUE_PLAYERS.length}</div>
          ${rank <= 3 ? `<div class="winnings-tag" style="margin-top:6px">💰 $${getPotWinning(rank)} projected</div>` : ''}
        </div>
      </div>
    </div>

    <div class="section-label">YOUR TEAM OF 5 QUEENS</div>
    ${queensHtml}

    <div class="section-label">EPISODE BREAKDOWN</div>
    <div class="ep-table-wrap">
      <div class="ep-table-header">
        <div class="ep-num-header">EP</div>
        <div class="ep-queen-cells">${queenHeaders}</div>
        <div class="ep-pts-header">PTS</div>
      </div>
      ${epRows}
      <div class="ep-row ep-total-row">
        <div class="ep-num" style="font-weight:800;color:var(--text)">Total</div>
        <div class="ep-queen-cells">
          ${player.team.map(qid => {
            const q = getQueen(qid);
            const t = q ? queenTotal(q) : 0;
            return `<div class="ep-cell"><div class="ep-cell-pts pos" style="font-size:14px">${t}</div></div>`;
          }).join('')}
        </div>
        <div class="ep-pts pos" style="font-size:18px">${total}</div>
      </div>
    </div>
    <div style="height:20px"></div>
  `;
}

// ── Screen: Queens (replaces old Episodes concept for queen tracking) ──
function renderQueens() {
  const active    = state.queens.filter(q => !q.eliminated);
  const eliminated = state.queens.filter(q => q.eliminated)
                                 .sort((a, b) => (b.eliminatedEp || 0) - (a.eliminatedEp || 0));

  const queenCard = (q) => {
    const total    = queenTotal(q);
    const initials = q.name.split(' ').map(w => w[0]).join('').slice(0, 2);
    // How many league players have this queen
    const draftedBy = LEAGUE_PLAYERS.filter(p => p.team.includes(q.id)).length;

    return `
      <div class="queen-stat-card ${q.eliminated ? 'elim-card' : ''}">
        <div class="queen-dot" style="background:${q.color};width:46px;height:46px;font-size:16px">${initials}</div>
        <div class="queen-info" style="flex:1">
          <div class="queen-name">${q.name}</div>
          <div class="queen-status ${q.eliminated ? 'out' : 'active'}">
            ${q.eliminated ? `❌ Elim Ep ${q.eliminatedEp}` : '✅ Still in'}
            <span style="margin-left:8px;color:var(--text-sub)">Drafted by ${draftedBy}</span>
          </div>
        </div>
        <div style="text-align:right">
          <div style="font-size:20px;font-weight:800;color:var(--text)">${total}</div>
          <div style="font-size:10px;color:var(--text-sub)">pts total</div>
        </div>
      </div>
    `;
  };

  document.getElementById('screen-queens').innerHTML = `
    <div class="screen-header">
      <div class="header-title">👸 Cast</div>
      <div class="header-sub">${active.length} still competing · ${eliminated.length} eliminated</div>
    </div>

    <div class="section-label">STILL COMPETING (${active.length})</div>
    ${active.sort((a,b) => queenTotal(b) - queenTotal(a)).map(queenCard).join('')}

    <div class="section-label">ELIMINATED (${eliminated.length})</div>
    ${eliminated.map(queenCard).join('')}

    <div style="height:20px"></div>
  `;
}

// ── Screen: Episodes ──────────────────────────────────────────
function renderEpisodes() {
  const episodesHtml = EPISODES.map(ep => {
    const future = !ep.aired;

    // Per-queen scores for this episode
    const queenScores = state.queens
      .filter(q => q.episodePoints[ep.number] !== undefined)
      .sort((a, b) => (b.episodePoints[ep.number] || 0) - (a.episodePoints[ep.number] || 0));

    const detailHtml = ep.aired ? `
      <div class="ep-detail ${state.expandedEp === ep.number ? 'open' : ''}" id="ep-detail-${ep.number}">
        <div class="ep-summary">${ep.summary}</div>
        <div class="section-label" style="padding:8px 0 6px">QUEEN SCORES THIS EPISODE</div>
        ${queenScores.filter(q => (q.episodePoints[ep.number] || 0) !== 0).map(q => {
          const pts    = q.episodePoints[ep.number] || 0;
          const codes  = q.episodeCodes[ep.number]  || '';
          const initials = q.name.split(' ').map(w=>w[0]).join('').slice(0,2);
          return `
            <div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:0.5px solid var(--card-border)">
              <div class="queen-dot" style="background:${q.color};width:32px;height:32px;font-size:11px;flex-shrink:0">${initials}</div>
              <div style="flex:1">
                <div style="font-size:13px;font-weight:600;color:var(--text)">${q.name}</div>
                <div style="margin-top:3px">${renderCodeChips(codes)}</div>
              </div>
              <div style="font-size:16px;font-weight:800;color:${pts>0?'var(--green)':'var(--red)'}">${pts>0?'+':''}${pts}</div>
            </div>
          `;
        }).join('')}
      </div>
    ` : '';

    return `
      <div class="ep-card ${ep.aired ? 'aired' : 'future'}"
           ${ep.aired ? `onclick="toggleEpisode(${ep.number})"` : ''}>
        <div class="ep-card-header">
          <div class="ep-num-bubble">${ep.number}</div>
          <div>
            <div class="ep-title">${ep.title}</div>
            ${ep.aired ? `<div class="ep-aired">✓ Aired</div>` : `<div class="ep-future">Upcoming</div>`}
          </div>
          ${ep.aired ? `<div class="ep-chevron">${state.expandedEp === ep.number ? '▲' : '▼'}</div>` : ''}
        </div>
        ${detailHtml}
      </div>
    `;
  }).join('');

  document.getElementById('screen-episodes').innerHTML = `
    <div class="screen-header">
      <div class="header-title">📺 Episodes</div>
      <div class="header-sub">Tap a card to see queen scores</div>
    </div>
    <div style="margin-top:8px;margin-bottom:16px">${episodesHtml}</div>
  `;
}

// ── Screen: Teams ─────────────────────────────────────────────
function renderTeams() {
  const ranked   = getRankedPlayers();
  const myPlayer = LEAGUE_PLAYERS.find(p => p.id === state.viewingPlayer);
  const filter   = state.teamsFilter;
  const activeQueens = state.queens.filter(q => !q.eliminated);

  // Queen filter chips
  const filterChips = `
    <div class="queen-filter-wrap">
      <div class="queen-filter-scroll">
        <button class="qf-chip ${!filter ? 'active' : ''}" onclick="setTeamsFilter(null)">All players</button>
        ${state.queens.map(q => {
          const initials = q.name.split(' ').map(w=>w[0]).join('').slice(0,2);
          const count = LEAGUE_PLAYERS.filter(p => p.team.includes(q.id)).length;
          return `<button class="qf-chip ${filter===q.id ? 'active' : ''} ${q.eliminated ? 'elim' : ''}"
                          style="--qcolor:${q.color}"
                          onclick="setTeamsFilter(${q.id})">
            <span class="qf-dot" style="background:${q.color}">${initials}</span>
            ${q.name.split(' ')[0]} (${count})
          </button>`;
        }).join('')}
      </div>
    </div>
  `;

  // Filtered + ranked players
  const displayed = filter
    ? ranked.filter(p => p.team.includes(filter))
    : ranked;

  const playerCards = displayed.map((p, i) => {
    const rank   = ranked.findIndex(r => r.id === p.id) + 1;
    const isMe   = p.id === state.viewingPlayer;
    const medal  = rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : `#${rank}`;

    const queenDots = p.team.map(qid => {
      const q = getQueen(qid);
      if (!q) return '';
      const initials = q.name.split(' ').map(w=>w[0]).join('').slice(0,2);
      const isWinner = p.pickedWinner === qid;
      const isHighlit = filter === qid;
      return `
        <div class="team-queen-dot ${q.eliminated ? 'elim' : ''} ${isHighlit ? 'highlit' : ''}"
             style="background:${q.eliminated ? '#333' : q.color}"
             title="${q.name}${isWinner ? ' 👑' : ''}${q.eliminated ? ' (eliminated)' : ''}">
          ${initials}${isWinner ? '<span class="crown-pip">👑</span>' : ''}
        </div>
      `;
    }).join('');

    return `
      <div class="team-card ${isMe ? 'is-me' : ''}" onclick="selectPlayer(${p.id}); switchTab('myteam')">
        <div class="team-card-left">
          <div class="team-rank-sm ${rank<=3?'medal':''}">${medal}</div>
          <div>
            <div class="team-player-name">${isMe ? '★ ' : ''}${p.name}</div>
            <div class="team-queen-dots">${queenDots}</div>
            ${p.pickedWinner ? `<div class="team-win-pick">👑 Pick: ${getQueen(p.pickedWinner)?.name || '?'}</div>` : ''}
          </div>
        </div>
        <div class="team-score-col">
          <div class="team-score-val ${rank<=3?'gold':''}">${p.total}</div>
          <div class="team-score-lbl">pts</div>
        </div>
      </div>
    `;
  }).join('');

  const filterLabel = filter
    ? `Players with ${getQueen(filter)?.name} (${displayed.length})`
    : `All ${LEAGUE_PLAYERS.length} players`;

  document.getElementById('screen-teams').innerHTML = `
    <div class="screen-header">
      <div class="header-title">👥 All Teams</div>
      <div class="header-sub">Tap a player to see their full breakdown · ★ = you</div>
    </div>
    ${filterChips}
    <div class="section-label">${filterLabel.toUpperCase()}</div>
    ${playerCards}
    <div style="height:20px"></div>
  `;
}

function setTeamsFilter(queenId) {
  state.teamsFilter = queenId;
  renderTeams();
}

// ── Score Entry Modal ─────────────────────────────────────────
function renderScoreModal() {
  const nextEp    = SEASON_CONFIG.airedEpisodes + 1;
  const queenPool = state.editingEpisode ? state.queens : getActiveQueens();

  // Ensure pendingCodes initialized for all queens in pool
  queenPool.forEach(q => {
    if (!state.pendingCodes[q.id]) {
      state.pendingCodes[q.id] = Object.fromEntries(Object.keys(SCORING_RULES).map(k => [k, 0]));
    }
  });

  const queenForms = queenPool.sort((a,b) => a.name.localeCompare(b.name)).map(queen => {
    const codes    = state.pendingCodes[queen.id];
    const initials = queen.name.split(' ').map(w=>w[0]).join('').slice(0,2);
    const epPts    = calcPendingPoints(queen.id);

    return `
      <div class="queen-score-entry" id="qse-${queen.id}">
        <div class="qse-header">
          <div style="display:flex;align-items:center;gap:10px">
            <div class="queen-dot" style="background:${queen.color};width:38px;height:38px;font-size:13px;flex-shrink:0">${initials}</div>
            <div class="qse-name">${queen.name}</div>
          </div>
          <div class="qse-ep-pts ${epPts > 0 ? 'pos' : epPts < 0 ? 'neg' : 'zero'}">${epPts > 0 ? '+' : ''}${epPts}</div>
        </div>
        <div class="qse-codes">
          ${renderCodeButtons(queen.id)}
        </div>
      </div>
    `;
  }).join('');

  const epLabel  = state.editingEpisode ? `Ep ${state.editingEpisode}` : `Ep ${nextEp}`;
  const isEdit   = !!state.editingEpisode;

  const existing = document.getElementById('score-modal');
  const modal    = existing || document.createElement('div');
  modal.id        = 'score-modal';
  modal.className = 'modal-overlay' + (state.adminModal ? ' open' : '');
  modal.innerHTML = `
    <div class="modal-header">
      <button class="modal-back" onclick="closeScoreModal()">← Back</button>
      <div class="modal-title">${isEdit ? '✏️ Edit' : '➕ Enter'} ${epLabel} Scores</div>
    </div>
    <div style="font-size:12px;color:var(--text-sub);padding:10px 14px 4px">
      All point buttons accumulate — tap multiple times to stack.<br>
      H/I/J/K are end-of-season bonuses — use at the finale.
    </div>
    ${queenForms}
    <div class="section-label">PLAYER SCORE PREVIEW</div>
    <div id="score-preview" class="preview-section">
      <div style="font-size:12px;color:var(--text-sub)">Select codes above to see changes.</div>
    </div>
    <button class="submit-btn" onclick="submitEpisodeScores()">
      ✓ ${isEdit ? 'Update' : 'Post'} ${epLabel} Scores
    </button>
  `;

  if (!existing) {
    document.querySelector('.screen-wrap').appendChild(modal);
  }
  updateScorePreview();
}

// Render the button row for a single queen in the score modal
// All codes accumulate — tap to add, tap − to remove
function renderCodeButtons(queenId) {
  const codes = state.pendingCodes[queenId];
  if (!codes) return '';

  const episodeCodes  = Object.entries(SCORING_RULES).filter(([,r]) => !r.is_seasonal).map(([c]) => c);
  const seasonalCodes = Object.entries(SCORING_RULES).filter(([,r]) => r.is_seasonal).map(([c]) => c);

  const makeBtn = (code, extraClass = '') => {
    const rule  = SCORING_RULES[code];
    const count = codes[code] || 0;
    const isNeg = rule.points < 0;
    return `
      <div class="accum-group">
        <button class="code-toggle accum ${count > 0 ? 'selected' : ''} ${isNeg ? 'neg-code' : ''} ${extraClass}"
                onclick="incrementCode(${queenId},'${code}')">
          <span class="code-btn-label">${rule.label}</span>
          <span class="code-pts-label">${rule.points > 0 ? '+' : ''}${rule.points}${rule.accumulates || count > 1 ? '×' : ''}</span>
          ${count > 0 ? `<span class="accum-count">×${count}</span>` : ''}
        </button>
        ${count > 0 ? `<button class="accum-minus" onclick="decrementCode(${queenId},'${code}')">−</button>` : ''}
      </div>
    `;
  };

  return `
    ${episodeCodes.map(c => makeBtn(c)).join('')}
    <div class="seasonal-divider"><span>Season-end bonuses</span></div>
    ${seasonalCodes.map(c => makeBtn(c, 'seasonal-code')).join('')}
  `;
}

function calcPendingPoints(queenId) {
  const codes = state.pendingCodes[queenId];
  if (!codes) return 0;
  return Object.keys(SCORING_RULES).reduce((pts, c) => pts + (codes[c] || 0) * SCORING_RULES[c].points, 0);
}

function refreshQueenEntry(queenId) {
  const container = document.getElementById(`qse-${queenId}`);
  if (!container) return;
  const epPts = calcPendingPoints(queenId);
  container.querySelector('.qse-ep-pts').textContent = `${epPts > 0 ? '+' : ''}${epPts}`;
  container.querySelector('.qse-ep-pts').className = `qse-ep-pts ${epPts > 0 ? 'pos' : epPts < 0 ? 'neg' : 'zero'}`;
  container.querySelector('.qse-codes').innerHTML = renderCodeButtons(queenId);
  updateScorePreview();
}

function toggleCode(queenId, code) {
  incrementCode(queenId, code);
}

function incrementCode(queenId, code) {
  if (!state.pendingCodes[queenId]) state.pendingCodes[queenId] = Object.fromEntries(Object.keys(SCORING_RULES).map(k => [k, 0]));
  state.pendingCodes[queenId][code] = (state.pendingCodes[queenId][code] || 0) + 1;
  refreshQueenEntry(queenId);
}

function decrementCode(queenId, code) {
  if (!state.pendingCodes[queenId]) return;
  const current = state.pendingCodes[queenId][code] || 0;
  state.pendingCodes[queenId][code] = Math.max(0, current - 1);
  refreshQueenEntry(queenId);
}

function updateScorePreview() {
  const preview = document.getElementById('score-preview');
  if (!preview) return;

  // For each league player, calculate how many points their queens would earn
  const deltas = LEAGUE_PLAYERS.map(player => {
    let delta = 0;
    player.team.forEach(qid => {
      delta += calcPendingPoints(qid);
    });
    return { player, delta };
  }).filter(d => d.delta !== 0)
    .sort((a, b) => b.delta - a.delta);

  if (deltas.length === 0) {
    preview.innerHTML = '<div style="font-size:12px;color:var(--text-sub)">Select codes above to see changes.</div>';
    return;
  }

  preview.innerHTML = `
    <div class="preview-title">How player scores will change</div>
    ${deltas.map(({ player, delta }) => `
      <div class="preview-row">
        <div class="preview-name">${player.name}</div>
        <div class="preview-delta">${delta > 0 ? '+' : ''}${delta} pts</div>
      </div>
    `).join('')}
  `;
}

function openScoreModal(episodeNumber) {
  state.editingEpisode = episodeNumber || null;
  const allQueens = episodeNumber
    ? state.queens  // show all queens (including eliminated) when editing past episode
    : getActiveQueens();

  // Reset or pre-populate pending codes
  allQueens.forEach(q => {
    if (episodeNumber) {
      // Pre-populate from existing episode codes
      const existing = parseCodes(q.episodeCodes[episodeNumber] || '');
      state.pendingCodes[q.id] = Object.fromEntries(Object.keys(SCORING_RULES).map(k => [k, 0]));
      Object.entries(existing).forEach(([code, count]) => {
        state.pendingCodes[q.id][code] = count;
      });
    } else {
      state.pendingCodes[q.id] = Object.fromEntries(Object.keys(SCORING_RULES).map(k => [k, 0]));
    }
  });
  state.adminModal = true;
  renderScoreModal();
  document.getElementById('score-modal').classList.add('open');
}

function closeScoreModal() {
  state.adminModal = false;
  const modal = document.getElementById('score-modal');
  if (modal) modal.classList.remove('open');
}

async function submitEpisodeScores() {
  const targetEp = state.editingEpisode || (SEASON_CONFIG.airedEpisodes + 1);
  const queenPool = state.editingEpisode ? state.queens : getActiveQueens();

  // Build codes array for each queen (all codes are counts now)
  const queensCodes = queenPool.map(queen => {
    const codes = state.pendingCodes[queen.id] || {};
    const parts = [];
    Object.keys(SCORING_RULES).forEach(c => {
      for (let i = 0; i < (codes[c] || 0); i++) parts.push(c);
    });
    return { queen_id: queen.id, codes: parts };
  });

  const session = window.SB?.getSession();
  if (session) {
    // Post to Supabase and reload all data
    closeScoreModal();
    showToast('⏳ Saving scores…');
    const result = await window.SB.postEpisodeScores(targetEp, queensCodes);
    if (result?.ok) {
      await window.SB.refreshData();
      state.queens = SHOW_QUEENS.map(q => ({ ...q }));
      const wasEditing = !!state.editingEpisode;
      state.pendingCodes = {};
      state.editingEpisode = null;
      showToast(`✅ Episode ${targetEp} scores ${wasEditing ? 'updated' : 'posted'}!`);
    } else {
      showToast(`❌ ${result?.error || 'Failed to save scores'}`);
      return;
    }
  } else {
    // Demo / offline mode: apply locally in memory
    queenPool.forEach(queen => {
      const qc = queensCodes.find(x => x.queen_id === queen.id);
      if (!qc) return;
      queen.episodeCodes[targetEp]  = qc.codes.join(',');
      queen.episodePoints[targetEp] = calcPendingPoints(queen.id);
    });
    if (!state.editingEpisode) SEASON_CONFIG.airedEpisodes = targetEp;
    state.pendingCodes   = {};
    state.editingEpisode = null;
    closeScoreModal();
    showToast(`✅ Episode ${targetEp} scores saved! (local demo)`);
  }

  renderAll();
}

// ── Queen Elimination ─────────────────────────────────────────
async function confirmEliminate(queenId) {
  const queen = getQueen(queenId);
  if (!queen) return;

  if (confirm(`Eliminate ${queen.name}? Their past points are kept but they won't appear in future score entry.`)) {
    const session = window.SB?.getSession();
    if (session) {
      await window.SB.eliminateQueen(queenId, SEASON_CONFIG.airedEpisodes);
      await window.SB.refreshData();
      state.queens = SHOW_QUEENS.map(q => ({ ...q }));
    } else {
      queen.eliminated   = true;
      queen.eliminatedEp = SEASON_CONFIG.airedEpisodes;
    }
    showToast(`💔 ${queen.name} has been eliminated`);
    renderQueens();
    renderLeaderboard();
  }
}

// ── Navigation ────────────────────────────────────────────────
function switchTab(tab) {
  state.currentTab = tab;
  document.querySelectorAll('.tab').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tab);
  });
  document.querySelectorAll('.screen').forEach(s => {
    s.classList.toggle('active', s.id === `screen-${tab}`);
  });
  renderScreen(tab);
}

function renderScreen(tab) {
  switch (tab) {
    case 'leaderboard': renderLeaderboard(); break;
    case 'myteam':      renderMyTeam();      break;
    case 'teams':       renderTeams();       break;
    case 'episodes':    renderEpisodes();    break;
    // 'chat' is handled by chat.js which patches renderScreen
    // 'settings' is handled by meatball.js which patches renderScreen
  }
}

function renderAll() {
  renderScreen(state.currentTab);
}

function selectPlayer(id) {
  state.viewingPlayer = id;
  const sel = document.getElementById('player-select');
  if (sel) sel.value = id;
}

function toggleEpisode(num) {
  state.expandedEp = state.expandedEp === num ? null : num;
  renderEpisodes();
}

// ── Auth Helpers ──────────────────────────────────────────────
async function adminRequestMagicLink() {
  const email = document.getElementById('admin-email-input')?.value?.trim();
  if (!email) { showToast('Enter your email first'); return; }

  const { error } = await window.SB.signInWithEmail(email);
  if (error) { showToast(`❌ ${error.message}`); return; }

  // Switch card to waiting state — offer both code entry (for PWA) and link tap (for browser)
  const card = document.querySelector('.admin-login-card');
  if (card) card.innerHTML = `
    <div class="login-icon">✉️</div>
    <div class="login-heading">Check your email</div>
    <div class="login-sub">
      Sent to <strong style="color:var(--text)">${email}</strong>.<br><br>
      Enter the <strong>6-digit code</strong> from the email:
    </div>
    <input type="number" id="otp-code-input" class="login-email-input"
           placeholder="123456" maxlength="6" inputmode="numeric"
           style="font-size:28px;letter-spacing:6px;text-align:center" />
    <button class="admin-action-btn" style="margin-top:12px" onclick="adminVerifyCode('${email}')">
      <span class="btn-icon">✓</span>
      <div><div>Verify Code</div><div class="btn-sub">Type the 6 digits from your email</div></div>
    </button>
    <div class="login-sub" style="margin-top:16px;color:var(--text-sub)">
      Or tap the magic link in your email and use the app in your browser.
    </div>
    <button class="admin-secondary-btn" style="margin-top:8px" onclick="renderMeatballSection('account')">
      Try a different email
    </button>
  `;
}

async function adminVerifyCode(email) {
  const token = document.getElementById('otp-code-input')?.value?.trim();
  if (!token) { showToast('Enter the code from your email'); return; }
  const btn = document.querySelector('.admin-login-card .admin-action-btn');
  if (btn) btn.textContent = 'Verifying…';
  const { error } = await window.SB.verifyOtpCode(email, token);
  if (!error) {
    state.queens = SHOW_QUEENS.map(q => ({ ...q }));
    const me = window.SB.getCurrentPlayer();
    if (me) state.viewingPlayer = me.id;
    renderAll();
  } else {
    showToast(`❌ ${error.message || 'Invalid or expired code — try sending a new one'}`);
    if (btn) btn.innerHTML = '<span class="btn-icon">✓</span><div><div>Verify Code</div><div class="btn-sub">Type the 6 digits from your email</div></div>';
  }
}

async function adminCheckSession() {
  const btn = document.querySelector('.admin-login-card .admin-action-btn');
  if (btn) btn.textContent = 'Checking…';
  const session = await window.SB.recheckSession();
  if (session) {
    state.queens = SHOW_QUEENS.map(q => ({ ...q }));
    const me = window.SB.getCurrentPlayer();
    if (me) state.viewingPlayer = me.id;
    renderAll();
  } else {
    showToast('Not found yet — make sure you tapped the link in your email first.');
    if (btn) btn.innerHTML = '<span class="btn-icon">✓</span><div><div>I\'ve tapped the link</div><div class="btn-sub">Tap to sign in</div></div>';
  }
}

async function adminSignOut() {
  await window.SB?.signOut();
  showToast('Signed out');
  renderAll();
}

// Called by supabase-client.js when real-time data changes arrive
window.onSupabaseUpdate = () => {
  state.queens = SHOW_QUEENS.map(q => ({ ...q }));
  renderAll();
};

// ── Tab Setup (callable after joining a league) ───────────────
function setupTabListeners() {
  // Player selector
  const sel = document.getElementById('player-select');
  if (sel) {
    sel.innerHTML = '';
    LEAGUE_PLAYERS.forEach(p => {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.name;
      sel.appendChild(opt);
    });
    sel.value = state.viewingPlayer;
    sel.onchange = () => {
      state.viewingPlayer = +sel.value;
      if (state.currentTab === 'myteam') renderMyTeam();
    };
  }

  // Tab buttons
  document.querySelectorAll('.tab').forEach(btn => {
    btn.onclick = () => switchTab(btn.dataset.tab);
  });
}

// ── Boot ──────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  function _showBootError(err) {
    document.body.innerHTML = `<div style="color:#fff;background:#1a0010;padding:24px;font-family:monospace;font-size:13px;white-space:pre-wrap;position:fixed;inset:0;overflow:auto;z-index:9999">BOOT ERROR:\n${err?.stack || err}</div>`;
  }
  try {

  // Register service worker for PWA
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(err => {
      console.warn('SW registration failed:', err);
    });
  }

  // Load data from Supabase (or fall back to static data.js)
  await window.SB.init();

  const sbConfigured = !!(window.SUPABASE_CONFIG?.url);
  // DEBUG: show saved session state visibly
  const _dbgSaved = localStorage.getItem('drfl_league_session');
  document.title = _dbgSaved ? 'HAS SESSION' : 'NO SESSION';

  if (sbConfigured) {
    // Check for a saved league session in localStorage
    const saved = localStorage.getItem('drfl_league_session');
    if (saved) {
      try {
        const session = JSON.parse(saved);
        state.leagueSession = session;
        window.SB.setLeague(session.leagueId, session.seasonId);
        await window.SB.refreshData();
      } catch (e) {
        console.warn('[Boot] Failed to restore league session', e);
        localStorage.removeItem('drfl_league_session');
        state.leagueSession = null;
      }
    }

    if (!state.leagueSession) {
      // Show the join screen — meatball.js will handle the rest after joining
      document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
      document.getElementById('screen-join').classList.add('active');
      document.querySelector('.tab-bar').style.display = 'none';
      if (typeof renderLeagueJoin === 'function') renderLeagueJoin();
      return;
    }
  } else {
    // Demo mode — use a synthetic leagueSession so the app continues normally
    state.leagueSession = { leagueId: 1, seasonId: 1, leagueName: 'Demo League' };
  }

  // Initialize queens from whichever data source was used
  state.queens = SHOW_QUEENS.map(q => ({ ...q }));

  // If logged in, set viewingPlayer to the current user
  const me = window.SB.getCurrentPlayer();
  if (me) state.viewingPlayer = me.id;

  setupTabListeners();
  renderAll();

  } catch(err) { _showBootError(err); }
});

