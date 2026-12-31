// ============================================================
// app.js — Drag Race Fantasy League Demo
// ============================================================

// ── App State ─────────────────────────────────────────────────
let state = {
  currentTab:     'leaderboard',
  viewingPlayer:  null,     // player whose team is shown on My Team; defaults to the signed-in player
  expandedEp:     null,
  adminModal:     false,
  teamsOpen:      [],
  teamsFilter:    null,     // queen ID to filter teams by, or null for all
  pendingCodes:   {},
  editingEpisode: null,     // episode number being edited, or null for new
  queens: [],  // populated in init() after data loads
  leagueSession:  null,     // { leagueId, seasonId, leagueName } once joined
  showMeatball:   false,    // meatball menu open state
  phase:          'loading', // loading | error | auth | join | gate | app
  my_leagues:     [],
  league_owner:   false,
  league_code:    null,
  sample:         false,
  profilePlayer:  null,
};

function current_player() {
  return window.SB?.getCurrentPlayer() || null;
}

function is_commissioner() {
  if (state.sample) return false;
  if (!window.SUPABASE_CONFIG?.url) return true;
  const profile = typeof window.my_player_profile === 'function' ? window.my_player_profile() : null;
  return !!(current_player()?.isAdmin || profile?.is_admin);
}

function is_league_manager() {
  return is_commissioner() || state.league_owner;
}

function set_phase(phase) {
  state.phase = phase;
  const app = document.querySelector('.app');
  if (app) app.dataset.phase = phase;
  if (phase !== 'app') closeMeatballMenu();
  update_app_bar();
  update_team_banner();
  if (typeof window.update_sample_banner === 'function') window.update_sample_banner();
}

function show_screen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === id));
}

function update_team_banner() {
  const el = document.getElementById('team-banner');
  if (!el) return;
  const status = typeof my_team_status === 'function' ? my_team_status() : 'locked';
  const show = state.phase === 'app' && state.currentTab === 'myteam' && !!window.SUPABASE_CONFIG?.url && is_league_manager() && !season_finished()
    && ['needs_team', 'no_profile'].includes(status);
  el.classList.toggle('show', show);
}

function empty_state_html(msg) {
  const status = typeof my_team_status === 'function' ? my_team_status() : 'locked';
  const can_pick = !!window.SUPABASE_CONFIG?.url && ['needs_team', 'no_profile'].includes(status);
  return `<div class="empty_state">
    <div class="empty_state_icon">👑</div>
    <div class="empty_state_title">No teams yet</div>
    <div class="empty_state_sub">${msg}</div>
    ${can_pick ? `<button class="btn btn-primary" onclick="renderMeatballSection('pick-team')">Pick my team</button>` : ''}
  </div>`;
}

function default_viewing_player() {
  const me = current_player();
  if (me) return me.id;
  return getRankedPlayers()[0]?.id ?? null;
}

function is_rule_seasonal(rule) {
  return !!(rule.is_seasonal || rule.seasonal);
}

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
function season_finished() {
  return SEASON_CONFIG.totalEpisodes > 0 && SEASON_CONFIG.airedEpisodes >= SEASON_CONFIG.totalEpisodes;
}

function playerTotal(player) {
  if (typeof player.finalTotal === 'number') return player.finalTotal;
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

function showToast(msg, is_error) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.toggle('error', !!is_error);
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 2400);
}

// ── Screen: Leaderboard ───────────────────────────────────────
function renderLeaderboard() {
  const ranked = getRankedPlayers();
  const cfg    = SEASON_CONFIG;
  const pct    = Math.round((cfg.airedEpisodes / cfg.totalEpisodes) * 100);
  const activeCount = getActiveQueens().length;

  if (!LEAGUE_PLAYERS.length) {
    document.getElementById('screen-leaderboard').innerHTML = `
      <div class="screen-header">
        <div class="header-title">🏁 Leaderboard</div>
        <div class="header-sub">${cfg.name} · Ep ${cfg.airedEpisodes}/${cfg.totalEpisodes} · ${activeCount} queens remaining</div>
      </div>
      ${empty_state_html('Pick yours in My Team to get started.')}`;
    return;
  }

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
            <div class="row-name">${esc_html(p.name)}</div>
            ${p.sub ? `<div class="name_sub">${esc_html(p.sub)}</div>` : ''}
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
  const my_status = typeof my_team_status === 'function' ? my_team_status() : 'locked';
  if (!state.sample && window.SUPABASE_CONFIG?.url && ['needs_team', 'no_profile'].includes(my_status) && season_finished()) {
    document.getElementById('screen-myteam').innerHTML = `
      <div class="screen-header"><div class="header-title">👑 My Team</div></div>
      <div class="empty_state">
        <div class="empty_state_icon">👑</div>
        <div class="empty_state_title">This season has finished</div>
        <div class="empty_state_sub">You weren't on a team this season. Find your name to see this season on your Profile, or browse the Teams tab.</div>
        <button class="btn btn-primary" onclick="renderMeatballSection('link-past')">Find my name</button>
      </div>`;
    return;
  }
  if (!state.sample && window.SUPABASE_CONFIG?.url && ['needs_team', 'no_profile'].includes(my_status)) {
    document.getElementById('screen-myteam').innerHTML = `
      <div class="screen-header"><div class="header-title">👑 My Team</div></div>
      <div class="empty_state">
        <div class="empty_state_icon">👑</div>
        <div class="empty_state_title">You haven't picked a team yet</div>
        <div class="empty_state_sub">Pick your queens to join the league. You can browse everyone else's teams on the Teams tab.</div>
        <button class="btn btn-primary" onclick="renderMeatballSection('pick-team')">Pick my team</button>
      </div>`;
    return;
  }
  const player = LEAGUE_PLAYERS.find(p => p.id === state.viewingPlayer) || LEAGUE_PLAYERS[0];
  if (!player) {
    document.getElementById('screen-myteam').innerHTML = `
      <div class="screen-header"><div class="header-title">👑 My Team</div></div>
      ${empty_state_html('Teams show up here as soon as players lock theirs in.')}`;
    return;
  }
  const me     = current_player();
  const is_me  = !!me && me.id === player.id;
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
        <div class="queen-dot" style="${dot_bg(queen)}">${initials}</div>
        <div class="queen-info">
          <div class="queen-name">${queen.name}</div>
          <div class="queen-status ${elim ? 'out' : 'active'}">
            ${elim ? `❌ Eliminated Ep ${queen.eliminatedEp}` : '✅ Still competing'}
          </div>
          ${isWinner ? `<div class="queen-crown">👑 ${is_me ? 'Your' : 'Their'} winner pick</div>` : ''}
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
      <span class="q-dot-sm" style="${dot_bg(q)}">${initials}</span>
    </div>`;
  }).join('');

  document.getElementById('screen-myteam').innerHTML = `
    <div class="team-player-header">
      <div class="header-sub" style="margin-bottom:4px">${is_me ? 'Your team' : 'Team'}</div>
      <div class="header-title">${esc_html(player.name)}</div>
      ${player.sub ? `<div class="name_sub">${esc_html(player.sub)}</div>` : ''}
      ${me && !is_me ? `<button class="link-btn" onclick="selectPlayer(${me.id}); renderMyTeam()">← Back to my team</button>` : ''}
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

    <div class="section-label">${is_me ? 'YOUR' : 'THEIR'} TEAM OF 5 QUEENS</div>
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
        <div class="queen-dot" style="${dot_bg(q)};width:46px;height:46px;font-size:16px">${initials}</div>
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
function can_add_episode() {
  return !state.sample && !!window.SUPABASE_CONFIG?.url && is_league_manager()
    && !!state.leagueSession && SEASON_CONFIG.totalEpisodes < 40;
}

async function add_episode() {
  if (!can_add_episode()) return;
  const { data, error } = await window.SB.client().rpc('add_episode', { p_season_id: state.leagueSession.seasonId });
  if (error) {
    showToast(/function|schema cache/i.test(String(error.message)) ? 'Run the latest database update first.' : 'Could not add an episode.', true);
    return;
  }
  await window.SB.refreshData();
  showToast(`Episode ${data} added`);
  renderAll();
}

function renderEpisodes() {
  const episodesHtml = EPISODES.map(ep => {
    const future = !ep.aired;

    // Per-queen scores for this episode
    const queenScores = state.queens
      .filter(q => q.episodePoints[ep.number] !== undefined)
      .sort((a, b) => (b.episodePoints[ep.number] || 0) - (a.episodePoints[ep.number] || 0));

    const detailHtml = ep.aired ? `
      <div class="ep-detail ${state.expandedEp === ep.number ? 'open' : ''}" id="ep-detail-${ep.number}">
        ${ep.summary ? `<div class="ep-summary">${ep.summary}</div>` : ''}
        <div class="section-label" style="padding:8px 0 6px">QUEEN SCORES THIS EPISODE</div>
        ${queenScores.filter(q => (q.episodePoints[ep.number] || 0) !== 0).map(q => {
          const pts    = q.episodePoints[ep.number] || 0;
          const codes  = q.episodeCodes[ep.number]  || '';
          const initials = q.name.split(' ').map(w=>w[0]).join('').slice(0,2);
          return `
            <div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:0.5px solid var(--card-border)">
              <div class="queen-dot" style="${dot_bg(q)};width:32px;height:32px;font-size:11px;flex-shrink:0">${initials}</div>
              <div style="flex:1">
                <div style="font-size:13px;font-weight:600;color:var(--text)">${q.name}</div>
                <div style="margin-top:3px">${renderCodeChips(codes)}</div>
              </div>
              <div style="font-size:16px;font-weight:800;color:${pts>0?'var(--green)':'var(--red)'}">${pts>0?'+':''}${pts}</div>
            </div>
          `;
        }).join('')}
        ${is_commissioner() ? `<button class="btn ep-edit-btn" onclick="event.stopPropagation(); openScoreModal(${ep.number})">✏️ Edit Ep ${ep.number} scores</button>` : ''}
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
    ${is_commissioner() && SEASON_CONFIG.airedEpisodes < SEASON_CONFIG.totalEpisodes
      ? `<button class="btn btn-primary cm-btn" onclick="openScoreModal()">📝 Enter Ep ${SEASON_CONFIG.airedEpisodes + 1} scores</button>` : ''}
    <div style="margin-top:8px;margin-bottom:16px">${episodesHtml}</div>
    ${can_add_episode() ? `<button class="btn cm-btn" style="margin-bottom:16px" onclick="add_episode()">+ Add an episode</button>` : ''}
  `;
}

// ── Screen: Teams ─────────────────────────────────────────────
function renderTeams() {
  const ranked   = getRankedPlayers();
  const my_id    = current_player()?.id ?? null;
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
            <span class="qf-dot" style="${dot_bg(q)}">${initials}</span>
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
    const isMe   = p.id === my_id;
    const medal  = rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : `#${rank}`;

    const queenDots = p.team.map(qid => {
      const q = getQueen(qid);
      if (!q) return '';
      const initials = q.name.split(' ').map(w=>w[0]).join('').slice(0,2);
      const isWinner = p.pickedWinner === qid;
      const isHighlit = filter === qid;
      return `
        <div class="team-queen-dot ${q.eliminated ? 'elim' : ''} ${isHighlit ? 'highlit' : ''}"
             style="${dot_bg(q, q.eliminated ? '#333' : q.color)}"
             title="${q.name}${isWinner ? ' 👑' : ''}${q.eliminated ? ' (eliminated)' : ''}">
          ${initials}${isWinner ? '<span class="crown-pip">👑</span>' : ''}
        </div>
      `;
    }).join('');

    const open = state.teamsOpen.includes(p.id);
    const detail = open ? `
      <div class="team-detail">
        ${p.team.map(qid => {
          const q = getQueen(qid);
          if (!q) return '';
          const initials = q.name.split(' ').map(w=>w[0]).join('').slice(0,2);
          const is_pick = p.pickedWinner === qid;
          return `<div class="team-detail-row ${q.eliminated ? 'elim' : ''}">
            <span class="qf-dot" style="${dot_bg(q)}">${initials}</span>
            <span class="team-detail-name">${esc_html(q.name)}${is_pick ? ' 👑' : ''}</span>
            <span class="team-detail-note">${q.eliminated ? 'out' + (q.eliminatedEp ? ' ep ' + q.eliminatedEp : '') : ''}</span>
            <span class="team-detail-pts">${queenTotal(q)}</span>
          </div>`;
        }).join('')}
        ${p.pickedWinner ? `<div class="team-detail-pick">👑 Winner pick: ${esc_html(getQueen(p.pickedWinner)?.name || '?')}</div>` : ''}
        <button class="team-detail-link" onclick="selectPlayer(${p.id}); switchTab('myteam')">Full breakdown →</button>
      </div>` : '';

    return `
      <div class="team-card ${isMe ? 'is-me' : ''} ${open ? 'is-open' : ''}" onclick="toggleTeamOpen(${p.id})">
        <div class="team-card-left">
          <div class="team-rank-sm ${rank<=3?'medal':''}">${medal}</div>
          <div>
            <div class="team-player-name">${isMe ? '★ ' : ''}${esc_html(p.name)}${p.sub ? ` <span class="name_sub">${esc_html(p.sub)}</span>` : ''}</div>
            <div class="team-queen-dots">${queenDots}</div>
            ${p.pickedWinner ? `<div class="team-win-pick">👑 Pick: ${getQueen(p.pickedWinner)?.name || '?'}</div>` : ''}
          </div>
        </div>
        <div class="team-score-col">
          <div class="team-score-val ${rank<=3?'gold':''}">${p.total}</div>
          <div class="team-score-lbl">pts</div>
        </div>
      </div>${detail}
    `;
  }).join('');

  const filterLabel = filter
    ? `Players with ${getQueen(filter)?.name} (${displayed.length})`
    : `All ${LEAGUE_PLAYERS.length} players`;

  if (!LEAGUE_PLAYERS.length) {
    document.getElementById('screen-teams').innerHTML = `
      <div class="screen-header"><div class="header-title">👥 All Teams</div></div>
      ${empty_state_html('Teams show up here as soon as players lock theirs in.')}`;
    return;
  }

  document.getElementById('screen-teams').innerHTML = `
    <div class="screen-header">
      <div class="header-title">👥 All Teams</div>
      <div class="header-sub">Tap a player to see their full breakdown${my_id ? ' · ★ = you' : ''}</div>
    </div>
    ${filterChips}
    <div class="section-label">${filterLabel.toUpperCase()}</div>
    ${playerCards}
    <div style="height:20px"></div>
  `;
}

function toggleTeamOpen(id) {
  const at = state.teamsOpen.indexOf(id);
  if (at >= 0) state.teamsOpen.splice(at, 1);
  else state.teamsOpen.push(id);
  renderTeams();
}

function setTeamsFilter(queenId) {
  state.teamsFilter = queenId;
  renderTeams();
}

// ── Score Entry Modal ─────────────────────────────────────────
function renderScoreModal() {
  const nextEp    = SEASON_CONFIG.airedEpisodes + 1;
  const queenPool = [...(state.editingEpisode ? state.queens : getActiveQueens())];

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
            <div class="queen-dot" style="${dot_bg(queen)};width:38px;height:38px;font-size:13px;flex-shrink:0">${initials}</div>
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

  const episodeCodes  = Object.entries(SCORING_RULES).filter(([,r]) => !is_rule_seasonal(r)).map(([c]) => c);
  const seasonalCodes = Object.entries(SCORING_RULES).filter(([,r]) => is_rule_seasonal(r)).map(([c]) => c);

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
        <div class="preview-name">${esc_html(player.name)}</div>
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
  if (state.phase !== 'app') return;
  state.currentTab = tab;
  document.querySelectorAll('.tab').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tab);
  });
  document.querySelectorAll('.screen').forEach(s => {
    s.classList.toggle('active', s.id === `screen-${tab}`);
  });
  update_team_banner();
  renderScreen(tab);
}

function renderScreen(tab) {
  switch (tab) {
    case 'leaderboard': renderLeaderboard(); break;
    case 'myteam':      renderMyTeam();      break;
    case 'teams':       renderTeams();       break;
    case 'episodes':    renderEpisodes();    break;
    case 'profile':     window.render_profile(); break;
    // 'chat' is handled by chat.js which patches renderScreen
    // 'settings' is handled by meatball.js which patches renderScreen
  }
}

function renderAll() {
  renderScreen(state.currentTab);
}

function selectPlayer(id) {
  state.viewingPlayer = id;
}

function toggleEpisode(num) {
  state.expandedEp = state.expandedEp === num ? null : num;
  renderEpisodes();
}

// Called by supabase-client.js when real-time data changes arrive
window.onSupabaseUpdate = () => {
  if (!state.leagueSession || state.phase !== 'app') return;
  state.queens = SHOW_QUEENS.map(q => ({ ...q }));
  if (!LEAGUE_PLAYERS.some(p => p.id === state.viewingPlayer)) state.viewingPlayer = default_viewing_player();
  update_app_bar();
  if (state.currentTab && document.getElementById(`screen-${state.currentTab}`)?.classList.contains('active')) renderAll();
};

// ── Shell ─────────────────────────────────────────────────────
function update_app_bar() {
  const title = document.getElementById('app-bar-title');
  const badge = document.getElementById('app-bar-badge');
  const in_league = state.phase === 'app' || state.phase === 'gate';
  if (title) title.textContent = in_league && state.leagueSession?.leagueName ? state.leagueSession.leagueName : 'Drag Race Fantasy';
  if (badge) badge.textContent = state.phase === 'app' && is_commissioner() && window.SUPABASE_CONFIG?.url ? 'Commissioner' : '';
}

function setupTabListeners() {
  document.querySelectorAll('.tab').forEach(btn => {
    btn.onclick = () => {
      if (btn.dataset.tab === 'myteam') {
        const me = current_player();
        if (me) state.viewingPlayer = me.id;
      }
      switchTab(btn.dataset.tab);
    };
  });
}
