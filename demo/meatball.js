// meatball.js — Meatball menu, settings panels, league join

// Patch renderScreen to handle 'settings'
(function patchRenderScreen() {
  const _orig = window.renderScreen;
  window.renderScreen = function(tab) {
    if (tab === 'settings') { renderSettingsScreen(); return; }
    _orig && _orig(tab);
  };
})();

// ── League Join Screen ──────────────────────────────────────────────────────

function renderLeagueJoin() {
  const el = document.getElementById('screen-join');
  el.innerHTML = `
    <div class="join-screen">
      <div class="join-title">🏁 Drag Race Fantasy League</div>
      <p style="color:var(--text-sub);text-align:center;margin:0">Enter your league credentials</p>
      <input id="join-code-input" class="join-field" type="text"
        placeholder="League ID (e.g. DRAG2026)" autocapitalize="characters" autocorrect="off" />
      <input id="join-pass-input" class="join-field" type="password" placeholder="Password" />
      <button class="btn btn-primary" style="width:100%" onclick="joinLeague()">Join League</button>
      <button class="btn" style="width:100%;margin-top:4px" onclick="showCreateLeagueFromJoin()">Create a League</button>
    </div>`;
}

async function joinLeague() {
  const code = (document.getElementById('join-code-input').value || '').trim().toUpperCase();
  const pass = document.getElementById('join-pass-input').value || '';
  if (!code || !pass) { showToast('Please enter league ID and password'); return; }
  const { data, error } = await window.SB.verifyLeague(code, pass);
  if (error || !data) { showToast('Invalid league ID or password'); return; }
  state.leagueSession = { leagueId: data.league_id, seasonId: data.season_id, leagueName: data.league_name };
  localStorage.setItem('drfl_league_session', JSON.stringify(state.leagueSession));
  window.SB.setLeague(data.league_id, data.season_id);
  await window.SB.refreshData();
  state.queens = SHOW_QUEENS.map(q => ({ ...q }));
  document.querySelector('.tab-bar').style.display = '';
  setupTabListeners();
  document.getElementById('screen-join').classList.remove('active');
  switchTab('leaderboard');
}

function showCreateLeagueFromJoin() {
  closeMeatballMenu();
  renderMeatballSection('create-league');
}

// ── Meatball Menu ───────────────────────────────────────────────────────────

function toggleMeatballMenu() {
  state.showMeatball = !state.showMeatball;
  renderMeatballMenu();
  document.getElementById('meatball-menu').classList.toggle('open', state.showMeatball);
  document.getElementById('meatball-backdrop').classList.toggle('visible', state.showMeatball);
}

function closeMeatballMenu() {
  state.showMeatball = false;
  document.getElementById('meatball-menu').classList.remove('open');
  document.getElementById('meatball-backdrop').classList.remove('visible');
}

function renderMeatballMenu() {
  const isAdmin = state.currentPlayer && state.currentPlayer.is_admin;
  const el = document.getElementById('meatball-menu');
  el.innerHTML = `
    <button class="meatball-menu-item" onclick="closeMeatballMenu();renderMeatballSection('settings')">⚙️ Settings</button>
    <button class="meatball-menu-item" onclick="closeMeatballMenu();renderMeatballSection('account')">👤 Account</button>
    <button class="meatball-menu-item" onclick="closeMeatballMenu();renderMeatballSection('league-info')">🏆 My League Info</button>
    <button class="meatball-menu-item" onclick="closeMeatballMenu();renderMeatballSection('create-league')">➕ Create a League</button>
    ${isAdmin ? `
    <div class="meatball-menu-divider"></div>
    <div class="meatball-menu-admin-label">Admin</div>
    <button class="meatball-menu-item" onclick="closeMeatballMenu();openScoreModal()">📝 Enter Scores</button>
    <button class="meatball-menu-item" onclick="closeMeatballMenu();renderMeatballSection('past-scores')">✏️ Edit Past Scores</button>
    <button class="meatball-menu-item" onclick="closeMeatballMenu();renderMeatballSection('elimination')">💔 Eliminate Queen</button>
    ` : ''}
  `;
}

// ── Meatball Section Router ─────────────────────────────────────────────────

function renderMeatballSection(section) {
  // Switch to settings screen and render the appropriate panel
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  const screen = document.getElementById('screen-settings');
  screen.classList.add('active');
  // Update active tab indicator (none selected since this isn't a tab)
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));

  switch (section) {
    case 'settings':       renderSettingsPanel(screen); break;
    case 'account':        renderAccountPanel(screen); break;
    case 'league-info':    renderLeagueInfoPanel(screen); break;
    case 'create-league':  renderCreateLeaguePanel(screen); break;
    case 'past-scores':    renderPastScoresPanel(screen); break;
    case 'elimination':    renderEliminationPanel(screen); break;
    case 'edit-rules':     renderEditRulesPanel(screen); break;
    default: screen.innerHTML = `<div class="screen-header"><div class="screen-title">Menu</div></div>`;
  }
}

function renderSettingsScreen() {
  // Called by patched renderScreen when tab='settings'
  renderMeatballSection('settings');
}

function backToMain() {
  switchTab(state.activeTab || 'leaderboard');
}

// ── Settings Panel ──────────────────────────────────────────────────────────

function renderSettingsPanel(screen) {
  const rules = Object.entries(SCORING_RULES);
  const rulesHtml = rules.map(([code, rule]) => `
    <div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:0.5px solid var(--card-border)">
      <span>${rule.shortLabel || rule.label}</span>
      <span style="color:var(--pink);font-weight:700">${rule.points > 0 ? '+' : ''}${rule.points} pts${rule.accumulates ? ' ×n' : ''}</span>
    </div>`).join('');

  const session = state.leagueSession;
  screen.innerHTML = `
    <div class="screen-header">
      <button class="back-btn" onclick="backToMain()">←</button>
      <div class="screen-title">Settings</div>
    </div>
    <div style="padding:16px">
      <div class="section-label">SCORING RULES</div>
      <div class="card" style="padding:0 16px">${rulesHtml}</div>

      <div class="section-label" style="margin-top:20px">LEAGUE</div>
      <div class="card">
        <div style="padding:12px 16px;color:var(--text-sub)">
          ${session ? session.leagueName : 'No league joined'}
        </div>
        ${session ? `<button class="btn btn-danger" style="width:calc(100% - 32px);margin:0 16px 12px" onclick="leaveLeague()">Leave League</button>` : ''}
      </div>
    </div>`;
}

function leaveLeague() {
  if (!confirm('Leave this league? You will need to re-enter the league ID and password.')) return;
  localStorage.removeItem('drfl_league_session');
  state.leagueSession = null;
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById('screen-join').classList.add('active');
  renderLeagueJoin();
}

// ── Account Panel ───────────────────────────────────────────────────────────

function renderAccountPanel(screen) {
  screen.innerHTML = `
    <div class="screen-header">
      <button class="back-btn" onclick="backToMain()">←</button>
      <div class="screen-title">Account</div>
    </div>
    <div style="padding:16px" id="account-panel-body">
      ${renderAccountBody()}
    </div>`;
}

function renderAccountBody() {
  const player = state.currentPlayer;
  if (player && player.auth_id) {
    return `
      <div class="card" style="padding:16px;margin-bottom:16px">
        <div style="font-weight:700;font-size:16px">${player.name}</div>
        <div style="color:var(--text-sub);margin-top:4px">${player.email || ''}</div>
        ${player.is_admin ? '<div style="color:var(--pink);font-size:12px;margin-top:4px">Admin</div>' : ''}
      </div>
      <button class="btn" style="width:100%" onclick="accountSignOut()">Sign Out</button>`;
  }
  return `
    <p style="color:var(--text-sub);margin:0 0 16px">Sign in to access admin features.</p>
    <div id="account-signin-form">
      <input id="account-email-input" class="join-field" type="email" placeholder="Your email address" style="margin-bottom:12px" />
      <button class="btn btn-primary" style="width:100%" onclick="accountRequestMagicLink()">Send Magic Link</button>
    </div>
    <div id="account-otp-form" style="display:none">
      <p style="color:var(--text-sub);margin:0 0 12px;font-size:14px">Enter the 6-digit code from your email:</p>
      <input id="account-otp-input" class="join-field" type="text" inputmode="numeric" maxlength="6" placeholder="000000" style="margin-bottom:12px;letter-spacing:6px;text-align:center;font-size:22px" />
      <button class="btn btn-primary" style="width:100%" onclick="accountVerifyOtp()">Verify Code</button>
      <button class="btn" style="width:100%;margin-top:8px" onclick="accountBackToEmail()">← Back</button>
    </div>`;
}

async function accountRequestMagicLink() {
  const email = (document.getElementById('account-email-input')?.value || '').trim();
  if (!email) { showToast('Enter your email address'); return; }
  const sb = window.SB.client ? window.SB.client() : null;
  if (!sb) { showToast('Not connected'); return; }
  const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
  if (error) { showToast('Error: ' + error.message); return; }
  document.getElementById('account-signin-form').style.display = 'none';
  document.getElementById('account-otp-form').style.display = 'block';
  showToast('Check your email for the code!');
}

async function accountVerifyOtp() {
  const email = (document.getElementById('account-email-input')?.value || '').trim();
  const token = (document.getElementById('account-otp-input')?.value || '').trim();
  if (!token || token.length !== 6) { showToast('Enter the 6-digit code'); return; }
  const sb = window.SB.client ? window.SB.client() : null;
  if (!sb) { showToast('Not connected'); return; }
  const { error } = await sb.auth.verifyOtp({ email, token, type: 'email' });
  if (error) { showToast('Invalid code: ' + error.message); return; }
  showToast('Signed in!');
  await window.SB.refreshData();
  const panel = document.getElementById('account-panel-body');
  if (panel) panel.innerHTML = renderAccountBody();
}

function accountBackToEmail() {
  document.getElementById('account-signin-form').style.display = 'block';
  document.getElementById('account-otp-form').style.display = 'none';
}

async function accountSignOut() {
  const sb = window.SB.client ? window.SB.client() : null;
  if (sb) await sb.auth.signOut();
  state.currentPlayer = LEAGUE_PLAYERS.find(p => p.id === 4) || LEAGUE_PLAYERS[0];
  showToast('Signed out');
  const panel = document.getElementById('account-panel-body');
  if (panel) panel.innerHTML = renderAccountBody();
}

// ── League Info Panel ───────────────────────────────────────────────────────

function renderLeagueInfoPanel(screen) {
  const session = state.leagueSession;
  const isAdmin = state.currentPlayer && state.currentPlayer.is_admin;
  const players = LEAGUE_PLAYERS || [];
  const totalPot = players.reduce((s, p) => s + (p.pot_contribution || 0), 0);

  screen.innerHTML = `
    <div class="screen-header">
      <button class="back-btn" onclick="backToMain()">←</button>
      <div class="screen-title">My League Info</div>
    </div>
    <div style="padding:16px">
      <div class="card" style="padding:16px">
        <div style="font-size:18px;font-weight:800;margin-bottom:8px">${session?.leagueName || 'League'}</div>
        <div style="color:var(--text-sub);margin-bottom:4px">League ID: <strong style="color:var(--text)">${session?.leagueId || '—'}</strong></div>
        <div style="color:var(--text-sub);margin-bottom:4px">Players: <strong style="color:var(--text)">${players.length}</strong></div>
        ${totalPot > 0 ? `<div style="color:var(--text-sub)">Prize Pot: <strong style="color:var(--pink)">$${totalPot}</strong></div>` : ''}
      </div>
      ${isAdmin ? `
      <div class="section-label" style="margin-top:20px">ADMIN</div>
      <button class="btn" style="width:100%" onclick="renderMeatballSection('edit-rules')">Edit Scoring Rules</button>
      ` : ''}
    </div>`;
}

// ── Create League Panel ─────────────────────────────────────────────────────

let _createLeagueState = { step: 1, name: '', joinCode: '', password: '', rules: [] };

function renderCreateLeaguePanel(screen) {
  _createLeagueState.step = 1;
  _createLeagueState.joinCode = _generateJoinCode();
  renderCreateLeagueStep(screen);
}

function _generateJoinCode() {
  return 'LEAGUE' + Math.random().toString(36).slice(2,6).toUpperCase();
}

function renderCreateLeagueStep(screen) {
  if (!screen) screen = document.getElementById('screen-settings');
  if (_createLeagueState.step === 1) {
    screen.innerHTML = `
      <div class="screen-header">
        <button class="back-btn" onclick="backToMain()">←</button>
        <div class="screen-title">Create a League</div>
      </div>
      <div style="padding:16px;display:flex;flex-direction:column;gap:12px">
        <div class="section-label">STEP 1 OF 3 — LEAGUE DETAILS</div>
        <input id="cl-name" class="join-field" type="text" placeholder="League Name" value="${_createLeagueState.name}" />
        <input id="cl-code" class="join-field" type="text" placeholder="Join Code" value="${_createLeagueState.joinCode}" autocapitalize="characters" autocorrect="off" />
        <input id="cl-pass" class="join-field" type="password" placeholder="Password" />
        <input id="cl-pass2" class="join-field" type="password" placeholder="Confirm Password" />
        <button class="btn btn-primary" onclick="createLeagueStep1Next()">Next: Scoring Rules →</button>
      </div>`;
  } else if (_createLeagueState.step === 2) {
    screen.innerHTML = `
      <div class="screen-header">
        <button class="back-btn" onclick="_createLeagueState.step=1;renderCreateLeagueStep()">←</button>
        <div class="screen-title">Scoring Rules</div>
      </div>
      <div style="padding:16px">
        <div class="section-label">STEP 2 OF 3 — CUSTOMIZE SCORING</div>
        <div id="rules-editor-list"></div>
        <button class="btn" style="width:100%;margin-top:8px" onclick="addRuleCard()">+ Add Rule</button>
        <button class="btn btn-primary" style="width:100%;margin-top:12px" onclick="createLeagueStep2Next()">Next: Review →</button>
      </div>`;
    renderRulesEditorList();
  } else if (_createLeagueState.step === 3) {
    screen.innerHTML = `
      <div class="screen-header">
        <button class="back-btn" onclick="_createLeagueState.step=2;renderCreateLeagueStep()">←</button>
        <div class="screen-title">Review & Create</div>
      </div>
      <div style="padding:16px">
        <div class="section-label">STEP 3 OF 3 — REVIEW</div>
        <div class="card" style="padding:16px;margin-bottom:16px">
          <div><strong>Name:</strong> ${_createLeagueState.name}</div>
          <div style="margin-top:8px"><strong>Join Code:</strong> ${_createLeagueState.joinCode}</div>
          <div style="margin-top:8px"><strong>Rules:</strong> ${_createLeagueState.rules.length} scoring rules</div>
        </div>
        <button class="btn btn-primary" style="width:100%" onclick="createLeagueSubmit()">Create League</button>
      </div>`;
  }
}

function createLeagueStep1Next() {
  const name = document.getElementById('cl-name').value.trim();
  const code = document.getElementById('cl-code').value.trim().toUpperCase();
  const pass = document.getElementById('cl-pass').value;
  const pass2 = document.getElementById('cl-pass2').value;
  if (!name) { showToast('Enter a league name'); return; }
  if (!code) { showToast('Enter a join code'); return; }
  if (!pass) { showToast('Enter a password'); return; }
  if (pass !== pass2) { showToast('Passwords do not match'); return; }
  _createLeagueState.name = name;
  _createLeagueState.joinCode = code;
  _createLeagueState.password = pass;
  _createLeagueState.rules = Object.entries(SCORING_RULES).map(([code, r]) => ({
    code, points: r.points, label: r.label, shortLabel: r.shortLabel || '',
    emoji: r.emoji || '', accumulates: !!r.accumulates, is_seasonal: !!r.is_seasonal,
    rule_type: r.ruleType || 'flat', multiplier_of: r.multiplierOf || '',
    multiplier_factor: r.multiplierFactor || 1, sort_order: r.sort_order || 0
  }));
  _createLeagueState.step = 2;
  renderCreateLeagueStep();
}

function createLeagueStep2Next() {
  _createLeagueState.step = 3;
  renderCreateLeagueStep();
}

async function createLeagueSubmit() {
  const { error } = await window.SB.createLeague(
    _createLeagueState.name, _createLeagueState.joinCode,
    _createLeagueState.password, _createLeagueState.rules
  );
  if (error) { showToast('Error: ' + (error.message || error)); return; }
  showToast('League created! Share code: ' + _createLeagueState.joinCode);
  backToMain();
}

// ── Scoring Rules Editor ────────────────────────────────────────────────────

function renderRulesEditorList() {
  const list = document.getElementById('rules-editor-list');
  if (!list) return;
  list.innerHTML = _createLeagueState.rules.map((rule, i) => renderRuleCard(rule, i)).join('');
}

function renderRuleCard(rule, i) {
  const codes = _createLeagueState.rules.map(r => r.code).filter(c => c !== rule.code);
  const codeOptions = codes.map(c => `<option value="${c}" ${rule.multiplier_of === c ? 'selected' : ''}>${c}</option>`).join('');
  return `
    <div class="rule-card" id="rule-card-${i}">
      <div class="rule-card-row">
        <input class="join-field" style="flex:1" type="text" placeholder="Label" value="${rule.label}"
          oninput="_createLeagueState.rules[${i}].label=this.value" />
        <input class="join-field" style="width:90px" type="text" placeholder="Short" value="${rule.shortLabel || ''}"
          oninput="_createLeagueState.rules[${i}].shortLabel=this.value" />
        <input class="join-field" style="width:60px" type="number" placeholder="Pts" value="${rule.points}"
          oninput="_createLeagueState.rules[${i}].points=parseInt(this.value)||0" />
      </div>
      <div class="rule-card-row">
        <select class="rule-type-select" onchange="_createLeagueState.rules[${i}].rule_type=this.value;renderRulesEditorList()">
          <option value="flat" ${rule.rule_type==='flat'?'selected':''}>Flat</option>
          <option value="multiplier" ${rule.rule_type==='multiplier'?'selected':''}>Multiplier</option>
          <option value="threshold" ${rule.rule_type==='threshold'?'selected':''}>Threshold</option>
        </select>
        <label style="display:flex;align-items:center;gap:6px;color:var(--text-sub);font-size:13px">
          <input type="checkbox" ${rule.accumulates?'checked':''} onchange="_createLeagueState.rules[${i}].accumulates=this.checked" /> Stacks
        </label>
        <label style="display:flex;align-items:center;gap:6px;color:var(--text-sub);font-size:13px">
          <input type="checkbox" ${rule.is_seasonal?'checked':''} onchange="_createLeagueState.rules[${i}].is_seasonal=this.checked" /> Seasonal
        </label>
        <button style="background:none;border:none;color:#ff4d6d;font-size:18px;cursor:pointer;margin-left:auto" onclick="removeRuleCard(${i})">🗑</button>
      </div>
      ${rule.rule_type === 'multiplier' ? `
      <div class="rule-card-row" style="font-size:13px;color:var(--text-sub)">
        × of <select class="rule-type-select" onchange="_createLeagueState.rules[${i}].multiplier_of=this.value">
          <option value="">—</option>${codeOptions}
        </select>
        × <input class="join-field" style="width:60px" type="number" step="0.1" value="${rule.multiplier_factor||1}"
          oninput="_createLeagueState.rules[${i}].multiplier_factor=parseFloat(this.value)||1" />
      </div>` : ''}
      ${rule.rule_type === 'threshold' ? `
      <div class="rule-card-row" style="font-size:13px;color:var(--text-sub)">
        when <select class="rule-type-select" onchange="_createLeagueState.rules[${i}].multiplier_of=this.value">
          <option value="">—</option>${codeOptions}
        </select>
        ≥ <input class="join-field" style="width:60px" type="number" value="${rule.multiplier_factor||2}"
          oninput="_createLeagueState.rules[${i}].multiplier_factor=parseInt(this.value)||2" /> times
      </div>` : ''}
    </div>`;
}

function addRuleCard() {
  const newCode = 'X' + (_createLeagueState.rules.length + 1);
  _createLeagueState.rules.push({
    code: newCode, points: 5, label: 'New Rule', shortLabel: '',
    emoji: '', accumulates: false, is_seasonal: false,
    rule_type: 'flat', multiplier_of: '', multiplier_factor: 1, sort_order: _createLeagueState.rules.length
  });
  renderRulesEditorList();
}

function removeRuleCard(i) {
  _createLeagueState.rules.splice(i, 1);
  renderRulesEditorList();
}

// ── Edit Rules Panel ────────────────────────────────────────────────────────

function renderEditRulesPanel(screen) {
  // Initialize from current SCORING_RULES
  _createLeagueState.rules = Object.entries(SCORING_RULES).map(([code, r]) => ({
    code, points: r.points, label: r.label, shortLabel: r.shortLabel || '',
    emoji: r.emoji || '', accumulates: !!r.accumulates, is_seasonal: !!r.is_seasonal,
    rule_type: r.ruleType || 'flat', multiplier_of: r.multiplierOf || '',
    multiplier_factor: r.multiplierFactor || 1, sort_order: r.sort_order || 0
  }));
  screen.innerHTML = `
    <div class="screen-header">
      <button class="back-btn" onclick="renderMeatballSection('league-info')">←</button>
      <div class="screen-title">Edit Scoring Rules</div>
    </div>
    <div style="padding:16px">
      <div id="rules-editor-list"></div>
      <button class="btn" style="width:100%;margin-top:8px" onclick="addRuleCard()">+ Add Rule</button>
      <button class="btn btn-primary" style="width:100%;margin-top:12px" onclick="saveEditedRules()">Save Rules</button>
    </div>`;
  renderRulesEditorList();
}

async function saveEditedRules() {
  const leagueId = state.leagueSession?.leagueId;
  if (!leagueId) { showToast('No league active'); return; }
  const { error } = await window.SB.updateLeagueRules(leagueId, _createLeagueState.rules);
  if (error) { showToast('Error saving rules'); return; }
  showToast('Rules saved!');
  await window.SB.refreshData();
  renderMeatballSection('league-info');
}

// ── Past Scores Panel ───────────────────────────────────────────────────────

function renderPastScoresPanel(screen) {
  const episodes = EPISODES || [];
  const episodeOptions = episodes.map(e =>
    `<option value="${e.id}">${e.label || 'Episode ' + e.episode_number}</option>`
  ).join('');

  screen.innerHTML = `
    <div class="screen-header">
      <button class="back-btn" onclick="backToMain()">←</button>
      <div class="screen-title">Edit Past Scores</div>
    </div>
    <div style="padding:16px">
      <div class="section-label">SELECT EPISODE</div>
      <select id="past-ep-select" class="join-field" style="margin-bottom:12px">
        ${episodeOptions}
      </select>
      <button class="btn btn-primary" style="width:100%" onclick="loadPastEpisodeScores()">Load Scores</button>
      <div id="past-scores-list" style="margin-top:16px"></div>
    </div>`;
}

async function loadPastEpisodeScores() {
  const episodeId = parseInt(document.getElementById('past-ep-select').value);
  if (!episodeId) return;
  const sb = window.SB.client ? window.SB.client() : null;
  if (!sb) { showToast('Not connected'); return; }
  const { data, error } = await sb.from('player_episode_scores')
    .select('*').eq('episode_id', episodeId);
  if (error) { showToast('Error loading scores'); return; }
  const list = document.getElementById('past-scores-list');
  if (!data || !data.length) {
    list.innerHTML = '<p style="color:var(--text-sub)">No scores found for this episode.</p>';
    return;
  }
  // Group by queen
  const queens = SHOW_QUEENS || [];
  const scoresByQueen = {};
  data.forEach(row => {
    if (!scoresByQueen[row.queen_id]) scoresByQueen[row.queen_id] = {};
    scoresByQueen[row.queen_id][row.code] = row.count;
  });
  list.innerHTML = queens.filter(q => scoresByQueen[q.id]).map(q => {
    const scores = scoresByQueen[q.id];
    const chips = Object.entries(scores).map(([code, count]) => {
      const rule = SCORING_RULES[code];
      const label = rule ? (rule.shortLabel || rule.label) : code;
      return `<span class="code-chip">${label}×${count}</span>`;
    }).join(' ');
    return `<div class="card" style="padding:12px 16px;margin-bottom:8px">
      <div style="font-weight:700">${q.name}</div>
      <div style="margin-top:6px">${chips}</div>
    </div>`;
  }).join('');
}

// ── Elimination Panel ───────────────────────────────────────────────────────

function renderEliminationPanel(screen) {
  const active = (SHOW_QUEENS || []).filter(q => !q.eliminated);
  screen.innerHTML = `
    <div class="screen-header">
      <button class="back-btn" onclick="backToMain()">←</button>
      <div class="screen-title">Eliminate Queen</div>
    </div>
    <div style="padding:16px">
      <div class="section-label">SELECT QUEEN TO ELIMINATE</div>
      ${active.map(q => `
        <div class="card" style="display:flex;justify-content:space-between;align-items:center;padding:12px 16px;margin-bottom:8px">
          <span style="font-weight:700">${q.name}</span>
          <button class="btn btn-danger" style="padding:6px 14px;font-size:13px" onclick="eliminateQueen(${q.id})">Eliminate</button>
        </div>`).join('')}
    </div>`;
}

async function eliminateQueen(queenId) {
  if (!confirm('Eliminate this queen?')) return;
  const sb = window.SB.client ? window.SB.client() : null;
  if (!sb) { showToast('Not connected'); return; }
  const { error } = await sb.from('queens').update({ eliminated: true }).eq('id', queenId);
  if (error) { showToast('Error: ' + error.message); return; }
  showToast('Queen eliminated');
  await window.SB.refreshData();
  renderMeatballSection('elimination');
}
