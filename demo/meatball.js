// meatball.js — Meatball menu, settings panels, league join

// Patch renderScreen to handle 'settings'
(function patchRenderScreen() {
  const _orig = window.renderScreen;
  window.renderScreen = function(tab) {
    if (tab === 'settings') { renderSettingsScreen(); return; }
    _orig && _orig(tab);
  };
})();

// ── Meatball Menu ───────────────────────────────────────────────────────────

function toggleMeatballMenu() {
  if (!['app', 'gate', 'join'].includes(state.phase)) { closeMeatballMenu(); return; }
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
  const commissioner = is_commissioner();
  const live = !!window.SUPABASE_CONFIG?.url;
  const phase = state.phase;
  const item = (action, label, extra) => `<button class="meatball-menu-item ${extra || ''}" onclick="closeMeatballMenu();${action}">${label}</button>`;
  const account_items = live ? `
    <div class="meatball-menu-divider"></div>
    ${item("renderMeatballSection('account')", '👤 Account')}
    ${item('switch_league()', '🔁 Switch league')}
    ${item('sign_out()', '🚪 Sign out')}` : '';
  let html = '';
  if (phase === 'app' && state.sample) {
    html = `
      ${item('switch_league()', '🔑 Join a league')}
      ${item("renderMeatballSection('settings')", '⚙️ Scoring Rules')}
      ${item("renderMeatballSection('create-league')", '➕ Create a League')}
      ${account_items}`;
  } else if (phase === 'app') {
    html = `
      ${item("renderMeatballSection('pick-team')", '🎯 Pick My Team')}
      ${item("renderMeatballSection('settings')", '⚙️ Scoring Rules')}
      ${item("renderMeatballSection('league-info')", '🏆 League Info')}
      ${item("renderMeatballSection('create-league')", '➕ Create a League')}
      ${commissioner ? `
      <div class="meatball-menu-divider"></div>
      <div class="meatball-menu-admin-label">Commissioner</div>
      ${item("switchTab('episodes');openScoreModal()", '📝 Enter Scores')}
      ${item("renderMeatballSection('past-scores')", '✏️ Edit Past Scores')}
      ${item("renderMeatballSection('elimination')", '💔 Eliminate Queen')}
      ${item("renderMeatballSection('edit-rules')", '📐 Edit Scoring Rules')}
      ${item("renderMeatballSection('season-setup')", '🗓️ Season Setup')}` : ''}
      ${account_items}`;
  } else if (phase === 'gate') {
    html = account_items;
  } else if (phase === 'join') {
    html = `
      ${item("renderMeatballSection('create-league')", '➕ Create a League')}
      <div class="meatball-menu-divider"></div>
      ${item('sign_out()', '🚪 Sign out')}`;
  }
  document.getElementById('meatball-menu').innerHTML = html;
}

// ── Meatball Section Router ─────────────────────────────────────────────────

function renderMeatballSection(section) {
  if (!['app', 'gate', 'join'].includes(state.phase)) return;
  if (state.sample && !['settings', 'account', 'create-league'].includes(section)) return;
  const screen = document.getElementById('screen-settings');
  show_screen('screen-settings');
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));

  switch (section) {
    case 'settings':       renderSettingsPanel(screen); break;
    case 'account':        renderAccountPanel(screen); break;
    case 'league-info':    renderLeagueInfoPanel(screen); break;
    case 'create-league':  renderCreateLeaguePanel(screen); break;
    case 'past-scores':    renderPastScoresPanel(screen); break;
    case 'elimination':    renderEliminationPanel(screen); break;
    case 'edit-rules':     renderEditRulesPanel(screen); break;
    case 'pick-team':      window.render_team_picker(screen); break;
    case 'season-setup':   window.render_season_setup(screen); break;
    default: screen.innerHTML = `<div class="screen-header"><div class="screen-title">Menu</div></div>`;
  }
}

function renderSettingsScreen() {
  // Called by patched renderScreen when tab='settings'
  renderMeatballSection('settings');
}

function backToMain() {
  go_home();
}

// ── Settings Panel ──────────────────────────────────────────────────────────

function renderSettingsPanel(screen) {
  const rules = Object.entries(SCORING_RULES);
  const rulesHtml = rules.map(([code, rule]) => `
    <div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:0.5px solid var(--card-border)">
      <span>${rule.shortLabel || rule.label}</span>
      <span style="color:var(--pink);font-weight:700">${rule.points > 0 ? '+' : ''}${rule.points} pts${rule.accumulates ? ' ×n' : ''}</span>
    </div>`).join('');

  screen.innerHTML = `
    <div class="screen-header">
      <button class="back-btn" onclick="backToMain()">←</button>
      <div class="screen-title">Scoring Rules</div>
    </div>
    <div style="padding:16px">
      <div class="section-label">SCORING RULES</div>
      <div class="card" style="padding:0 16px">${rulesHtml}</div>

    </div>`;
}

// ── Account Panel ───────────────────────────────────────────────────────────

let account_pending_email = '';

function renderAccountPanel(screen) {
  const player = current_player();
  const profile = typeof window.my_player_profile === 'function' ? window.my_player_profile() : null;
  const session = window.SB.getSession();
  const name = player?.name || profile?.display_name || 'Signed in';
  const meta = session?.user?.user_metadata || {};
  const names = {
    first: meta.first_name || (profile && !profile.real_label ? profile.display_name : '') || '',
    last: meta.last_name || '',
  };
  screen.innerHTML = `
    <div class="screen-header">
      <button class="back-btn" onclick="backToMain()">←</button>
      <div class="screen-title">Account</div>
    </div>
    <div style="padding:16px">
      <div class="card" style="padding:16px;margin-bottom:16px">
        <div style="font-weight:700;font-size:16px">${esc_html(name)}</div>
        <div style="color:var(--text-sub);margin-top:4px">${esc_html(session?.user?.email || '')}</div>
        ${is_commissioner() ? '<div style="color:var(--pink);font-size:12px;margin-top:4px">Commissioner</div>' : ''}
      </div>
      <div class="card" style="padding:16px;margin-bottom:16px">
        <div class="section-label" style="padding:0 0 8px">CHANGE EMAIL</div>
        ${account_pending_email ? `
          <p class="auth_hint" style="text-align:left;margin:0 0 10px">Enter the code we sent to <strong>${esc_html(account_pending_email)}</strong>.</p>
          <input id="account-email-code" class="join-field auth_code" type="text" inputmode="numeric" autocomplete="one-time-code"
            maxlength="10" placeholder="Code" onkeydown="if(event.key==='Enter')confirm_email_change()" />
          <div id="account-email-msg" class="auth_msg"></div>
          <button id="account-email-btn" class="btn btn-primary" style="width:100%" onclick="confirm_email_change()">Confirm new email</button>
          <button class="link-btn" onclick="cancel_email_change()">Cancel</button>` : `
          <input id="account-email" class="join-field" type="email" inputmode="email" autocomplete="email"
            autocapitalize="off" autocorrect="off" placeholder="New email address"
            onkeydown="if(event.key==='Enter')start_email_change()" />
          <div id="account-email-msg" class="auth_msg"></div>
          <button id="account-email-btn" class="btn" style="width:100%" onclick="start_email_change()">Send code to new email</button>`}
      </div>
      ${profile ? `
      <div class="card" style="padding:16px;margin-bottom:16px">
        <div class="section-label" style="padding:0 0 8px">YOUR NAME</div>
        <input id="account-first" class="join-field" type="text" maxlength="30" autocomplete="given-name"
          placeholder="First name" value="${esc_html(names.first)}" />
        <input id="account-last" class="join-field" type="text" maxlength="30" autocomplete="family-name"
          placeholder="Last name" value="${esc_html(names.last)}" style="margin-top:8px" />
        <div class="section-label" style="padding:14px 0 8px">DRAG NAME (OPTIONAL)</div>
        <input id="account-drag" class="join-field" type="text" maxlength="40"
          placeholder="Your drag name" value="${esc_html(profile.drag_name || '')}"
          onkeydown="if(event.key==='Enter')save_account_name()" style="margin-top:0" />
        <p class="auth_hint" style="text-align:left;margin:8px 0 0">With a drag name, that is what shows in the league and your first name and last initial appear small underneath. Without one, the league shows your first name and last initial.</p>
        <div id="account-msg" class="auth_msg"></div>
        <button id="account-save" class="btn btn-primary" style="width:100%" onclick="save_account_name()">Save changes</button>
      </div>` : ''}
      <button class="btn" style="width:100%" onclick="sign_out()">Sign out</button>
    </div>`;
}

function account_email_say(text) {
  const el = document.getElementById('account-email-msg');
  if (el) el.textContent = text || '';
}

async function start_email_change() {
  const next = (document.getElementById('account-email')?.value || '').trim();
  const current = (window.SB.getSession()?.user?.email || '').toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(next)) { account_email_say('Enter a valid email address.'); return; }
  if (next.toLowerCase() === current) { account_email_say('That is already your email.'); return; }
  const btn = document.getElementById('account-email-btn');
  if (btn) btn.disabled = true;
  const { error } = await window.SB.changeEmail(next);
  if (btn) btn.disabled = false;
  if (error) {
    account_email_say(/already|registered|exists/i.test(String(error.message))
      ? 'That email already has an account.'
      : (error.message || 'Could not send the code. Try again.'));
    return;
  }
  account_pending_email = next;
  renderAccountPanel(document.getElementById('screen-settings'));
}

async function confirm_email_change() {
  const code = (document.getElementById('account-email-code')?.value || '').trim();
  if (!/^\d{6,10}$/.test(code)) { account_email_say('Enter the 6 to 10 digit code from your email.'); return; }
  const btn = document.getElementById('account-email-btn');
  if (btn) btn.disabled = true;
  const { error } = await window.SB.verifyEmailChange(account_pending_email, code);
  if (btn) btn.disabled = false;
  if (error) { account_email_say('That code did not work. Check it and try again.'); return; }
  account_pending_email = '';
  showToast('Email updated');
  renderAccountPanel(document.getElementById('screen-settings'));
}

function cancel_email_change() {
  account_pending_email = '';
  renderAccountPanel(document.getElementById('screen-settings'));
}

async function save_account_name() {
  const profile = typeof window.my_player_profile === 'function' ? window.my_player_profile() : null;
  const msg = document.getElementById('account-msg');
  const say = (t) => { if (msg) msg.textContent = t || ''; };
  const clean = (id) => (document.getElementById(id)?.value || '').trim().replace(/\s+/g, ' ');
  if (!profile) return;
  const first = clean('account-first');
  const last = clean('account-last');
  const drag = clean('account-drag');
  if (!first || !last) { say('Enter your first and last name.'); return; }
  const real = `${first} ${last.charAt(0).toUpperCase()}.`.slice(0, 40);
  const shown = (drag || real).slice(0, 40);
  if (shown === profile.display_name && real === profile.real_label && (drag || null) === (profile.drag_name || null)) {
    say('No changes to save.');
    return;
  }
  const btn = document.getElementById('account-save');
  if (btn) btn.disabled = true;
  const sb = window.SB.client();
  const { error } = await sb.from('players')
    .update({ display_name: shown, drag_name: drag || null, real_label: real }).eq('id', profile.id);
  if (btn) btn.disabled = false;
  if (error) { say('Could not save. Check your connection and try again.'); return; }
  try { await sb.auth.updateUser({ data: { first_name: first, last_name: last, display_name: real } }); } catch (e) { /* metadata is best effort */ }
  try { await window.refresh_team_status(); } catch (e) { /* keeps last known */ }
  try { await window.SB.refreshData(); } catch (e) { /* keeps last known */ }
  say('');
  showToast('Saved');
  renderAccountPanel(document.getElementById('screen-settings'));
}

// ── League Info Panel ───────────────────────────────────────────────────────

function renderLeagueInfoPanel(screen) {
  const session = state.leagueSession;
  const isAdmin = is_commissioner();
  const players = LEAGUE_PLAYERS || [];
  const totalPot = players.reduce((s, p) => s + (p.pot_contribution || 0), 0);

  screen.innerHTML = `
    <div class="screen-header">
      <button class="back-btn" onclick="backToMain()">←</button>
      <div class="screen-title">My League Info</div>
    </div>
    <div style="padding:16px">
      <div class="card" style="padding:16px">
        <div style="font-size:18px;font-weight:800;margin-bottom:8px">${esc_html(session?.leagueName || 'League')}</div>
        <div id="league-code-row"></div>
        <div style="color:var(--text-sub);margin-bottom:4px">Players: <strong style="color:var(--text)">${players.length}</strong></div>
        ${totalPot > 0 ? `<div style="color:var(--text-sub)">Prize Pot: <strong style="color:var(--pink)">$${totalPot}</strong></div>` : ''}
      </div>
      ${isAdmin ? `
      <div class="section-label" style="margin-top:20px">COMMISSIONER</div>
      <button class="btn" style="width:100%" onclick="renderMeatballSection('edit-rules')">Edit Scoring Rules</button>
      ` : ''}
    </div>`;
  if (session && window.SUPABASE_CONFIG?.url) load_league_code_row(session.leagueId);
}

async function load_league_code_row(league_id) {
  const code = state.league_code || (await window.SB.leagueJoinCode(league_id)).data;
  const row = document.getElementById('league-code-row');
  if (!code || !row || state.leagueSession?.leagueId !== league_id) return;
  row.innerHTML = `
    <div style="color:var(--text-sub);margin-bottom:6px">League code (share this to invite players)</div>
    <div class="code_display_row">
      <div class="code_display code_display_sm">${esc_html(code)}</div>
      <button class="btn" onclick="copy_text('${esc_html(code)}', 'League code copied')">Copy</button>
    </div>`;
}

// ── Create League Panel ─────────────────────────────────────────────────────

let _createLeagueState = { step: 1, name: '', joinCode: '', rules: [] };

function renderCreateLeaguePanel(screen) {
  _createLeagueState.step = 1;
  _createLeagueState.name = '';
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
        <input id="cl-name" class="join-field" type="text" placeholder="League Name" value="${esc_html(_createLeagueState.name)}" />
        <input id="cl-code" class="join-field" type="text" placeholder="Join Code" value="${esc_html(_createLeagueState.joinCode)}" autocapitalize="characters" autocorrect="off" />
        <div class="auth_hint" style="text-align:left">Players use this code to join. You can change it before creating.</div>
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
          <div><strong>Name:</strong> ${esc_html(_createLeagueState.name)}</div>
          <div style="margin-top:8px"><strong>Join Code:</strong> ${esc_html(_createLeagueState.joinCode)}</div>
          <div style="margin-top:8px"><strong>Rules:</strong> ${_createLeagueState.rules.length} scoring rules</div>
        </div>
        <button id="cl-submit" class="btn btn-primary" style="width:100%" onclick="createLeagueSubmit()">Create League</button>
      </div>`;
  }
}

function createLeagueStep1Next() {
  const name = document.getElementById('cl-name').value.trim();
  const code = document.getElementById('cl-code').value.trim().toUpperCase();
  if (!name) { showToast('Enter a league name'); return; }
  if (!code) { showToast('Enter a join code'); return; }
  _createLeagueState.name = name;
  _createLeagueState.joinCode = code;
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
  const btn = document.getElementById('cl-submit');
  if (btn) btn.disabled = true;
  const { data, error, rules_error } = await window.SB.createLeague(
    _createLeagueState.name, _createLeagueState.joinCode, _createLeagueState.rules
  );
  if (error) {
    if (btn) btn.disabled = false;
    const msg = String(error.message || error);
    showToast(/duplicate|already|unique/i.test(msg) ? 'That join code is taken. Pick another.' : 'Error: ' + msg);
    return;
  }
  if (rules_error) showToast('League created, but custom scoring rules were not saved');
  render_league_created(document.getElementById('screen-settings'), {
    leagueId: data.id, seasonId: data.season_id, leagueName: data.name, joinCode: data.join_code,
  });
}

let _created_league = null;

function render_league_created(screen, league) {
  _created_league = league;
  screen.innerHTML = `
    <div class="screen-header">
      <div class="screen-title">League created</div>
    </div>
    <div style="padding:20px;display:flex;flex-direction:column;gap:14px;align-items:center;text-align:center">
      <div style="font-size:18px;font-weight:800">${esc_html(league.leagueName)}</div>
      <div class="auth_hint">Share this code with your players. They enter it after signing in to join.</div>
      <div class="code_display">${esc_html(league.joinCode)}</div>
      <button class="btn" style="width:100%" onclick="copy_text('${esc_html(league.joinCode)}', 'League code copied')">Copy code</button>
      <button class="btn btn-primary" style="width:100%" onclick="continue_after_create()">Continue</button>
    </div>`;
}

function continue_after_create() {
  if (!_created_league) { go_home(); return; }
  const l = _created_league;
  _created_league = null;
  enter_league({ leagueId: l.leagueId, seasonId: l.seasonId, leagueName: l.leagueName });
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
  const aired = (EPISODES || []).filter(e => e.aired);
  screen.innerHTML = `
    <div class="screen-header">
      <button class="back-btn" onclick="backToMain()">←</button>
      <div class="screen-title">Edit Past Scores</div>
    </div>
    <div style="padding:16px">
      ${aired.map(e => `
        <div class="card" style="display:flex;justify-content:space-between;align-items:center;padding:12px 16px;margin-bottom:8px">
          <span style="font-weight:700">${e.title}</span>
          <button class="btn" style="padding:6px 14px;font-size:13px" onclick="switchTab('episodes');openScoreModal(${e.number})">Edit</button>
        </div>`).join('') || '<p style="color:var(--text-sub)">No aired episodes yet.</p>'}
    </div>`;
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
  if (window.SUPABASE_CONFIG?.url) {
    const res = await window.SB.eliminateQueen(queenId, SEASON_CONFIG.airedEpisodes);
    if (!res || res.error) { showToast('Error: ' + (res?.error?.message || 'not allowed')); return; }
    await window.SB.refreshData();
  } else {
    const q = SHOW_QUEENS.find(x => x.id === queenId);
    if (q) { q.eliminated = true; q.eliminatedEp = SEASON_CONFIG.airedEpisodes; }
  }
  state.queens = SHOW_QUEENS.map(q => ({ ...q }));
  showToast('Queen eliminated');
  renderMeatballSection('elimination');
}
