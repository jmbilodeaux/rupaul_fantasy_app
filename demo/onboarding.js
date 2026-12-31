const saved_league_key = 'drfl_league_session';
let auth_email = '';
let auth_first = '';
let auth_last = '';
let auth_mode = 'signup';
let pending_league = null;

function esc_html(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function league_session_from_row(row) {
  return { leagueId: row.league_id, seasonId: row.season_id, leagueName: row.league_name };
}

function read_saved_league() {
  try {
    const raw = JSON.parse(localStorage.getItem(saved_league_key) || 'null');
    if (!raw || raw.preview || !Number.isFinite(Number(raw.leagueId)) || !Number.isFinite(Number(raw.seasonId))) {
      localStorage.removeItem(saved_league_key);
      return null;
    }
    return { leagueId: Number(raw.leagueId), seasonId: Number(raw.seasonId), leagueName: String(raw.leagueName || 'League') };
  } catch (e) {
    localStorage.removeItem(saved_league_key);
    return null;
  }
}

function clear_saved_league() {
  localStorage.removeItem(saved_league_key);
}

function start_league_session(session) {
  state.sample = false;
  state.leagueSession = session;
  state.viewingPlayer = null;
  state.currentTab = 'leaderboard';
  state.teamsFilter = null;
  state.teamsOpen = [];
  state.expandedEp = null;
  state.league_owner = false;
  state.league_code = null;
  localStorage.setItem(saved_league_key, JSON.stringify(session));
  if (typeof window.reset_chat === 'function') window.reset_chat();
  window.SB.setLeague(session.leagueId, session.seasonId);
}

function reset_local_state() {
  clear_saved_league();
  state.sample = false;
  state.profilePlayer = null;
  state.leagueSession = null;
  state.viewingPlayer = null;
  state.currentTab = 'leaderboard';
  state.teamsFilter = null;
  state.teamsOpen = [];
  state.expandedEp = null;
  state.league_owner = false;
  state.league_code = null;
  state.my_leagues = [];
  pending_league = null;
  if (typeof window.reset_chat === 'function') window.reset_chat();
  if (typeof window.reset_team_status === 'function') window.reset_team_status();
}

function copy_text(text, label) {
  const done = () => showToast(label || 'Copied');
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(done, () => copy_text_fallback(text, done));
  } else {
    copy_text_fallback(text, done);
  }
}

function copy_text_fallback(text, done) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand('copy'); done(); } catch (e) { showToast('Copy failed'); }
  ta.remove();
}

function set_inline_msg(text) {
  const el = document.getElementById('inline-msg');
  if (el) el.textContent = text || '';
}

function show_loading(msg) {
  set_phase('loading');
  show_screen('screen-auth');
  document.getElementById('screen-auth').innerHTML = `
    <div class="join-screen">
      <div class="join-title">🏁 Drag Race Fantasy League</div>
      <p class="auth_hint">${esc_html(msg || 'Loading…')}</p>
    </div>`;
}

function show_boot_error(msg, retry_call) {
  set_phase('error');
  show_screen('screen-auth');
  document.getElementById('screen-auth').innerHTML = `
    <div class="join-screen">
      <div class="join-title">Can't reach the server</div>
      <p class="auth_hint">${esc_html(msg)}</p>
      <button class="btn btn-primary" style="width:100%" onclick="${retry_call}">Try again</button>
      ${window.SB.getSession() ? '<button class="link-btn" onclick="sign_out()">Sign out</button>' : ''}
    </div>`;
}

function show_auth() {
  set_phase('auth');
  render_auth_email();
}

function render_auth_email() {
  show_screen('screen-auth');
  document.getElementById('screen-auth').innerHTML = `
    <div class="join-screen">
      <div class="join-title">🏁 Drag Race Fantasy League</div>
      <div class="auth_modes" role="tablist">
        <button class="auth_mode${auth_mode === 'signup' ? ' on' : ''}" role="tab" aria-selected="${auth_mode === 'signup'}" onclick="set_auth_mode('signup')">Sign up</button>
        <button class="auth_mode${auth_mode === 'login' ? ' on' : ''}" role="tab" aria-selected="${auth_mode === 'login'}" onclick="set_auth_mode('login')">Log in</button>
      </div>
      <p class="auth_hint">${auth_mode === 'signup'
        ? "Tell us your name and email. We'll send a code, no password needed."
        : "Enter your email and we'll send you a code."}</p>
      ${auth_mode === 'signup' ? `<input id="auth-first" class="join-field" type="text" autocomplete="given-name"
        autocapitalize="words" maxlength="30" placeholder="First name" value="${esc_html(auth_first)}"
        onkeydown="if(event.key==='Enter')document.getElementById('auth-last').focus()" />
      <input id="auth-last" class="join-field" type="text" autocomplete="family-name"
        autocapitalize="words" maxlength="30" placeholder="Last name" value="${esc_html(auth_last)}"
        onkeydown="if(event.key==='Enter')document.getElementById('auth-email').focus()" />` : ''}
      <input id="auth-email" class="join-field" type="email" inputmode="email" autocomplete="email"
        autocapitalize="off" autocorrect="off" placeholder="Your email address" value="${esc_html(auth_email)}"
        onkeydown="if(event.key==='Enter')auth_send_code()" />
      <div id="inline-msg" class="auth_msg"></div>
      <button id="auth-send-btn" class="btn btn-primary" style="width:100%" onclick="auth_send_code()">Email me a code</button>
    </div>`;
}

function render_auth_code() {
  show_screen('screen-auth');
  document.getElementById('screen-auth').innerHTML = `
    <div class="join-screen">
      <div class="join-title">Check your email</div>
      <p class="auth_hint">Enter the code we sent to <strong>${esc_html(auth_email)}</strong>. It can be 6 to 10 digits.</p>
      <input id="auth-code" class="join-field auth_code" type="text" inputmode="numeric" autocomplete="one-time-code"
        maxlength="10" placeholder="Code" onkeydown="if(event.key==='Enter')auth_verify_code()" />
      <div id="inline-msg" class="auth_msg"></div>
      <button id="auth-verify-btn" class="btn btn-primary" style="width:100%" onclick="auth_verify_code()">Continue</button>
      <button class="link-btn" onclick="auth_send_code(true)">Resend code</button>
      <button class="link-btn" onclick="render_auth_email()">Use a different email</button>
    </div>`;
}

function set_auth_mode(mode) {
  auth_first = (document.getElementById('auth-first')?.value ?? auth_first).trim();
  auth_last = (document.getElementById('auth-last')?.value ?? auth_last).trim();
  auth_email = (document.getElementById('auth-email')?.value || auth_email).trim();
  auth_mode = mode;
  render_auth_email();
}

async function auth_send_code(resend) {
  if (!resend) {
    auth_email = (document.getElementById('auth-email')?.value || '').trim();
    if (auth_mode === 'signup') {
      auth_first = (document.getElementById('auth-first')?.value || '').trim().replace(/\s+/g, ' ');
      auth_last = (document.getElementById('auth-last')?.value || '').trim().replace(/\s+/g, ' ');
    }
  }
  if (auth_mode === 'signup' && (!auth_first || !auth_last)) { set_inline_msg('Enter your first and last name.'); return; }
  if (!/^\S+@\S+\.\S+$/.test(auth_email)) { set_inline_msg('Enter a valid email address.'); return; }
  const btn = document.getElementById('auth-send-btn');
  if (btn) btn.disabled = true;
  const signing_up = auth_mode === 'signup';
  const { error } = await window.SB.signInWithEmail(auth_email, signing_up ? { first: auth_first, last: auth_last } : null, signing_up);
  if (error) {
    if (btn) btn.disabled = false;
    set_inline_msg(!signing_up && /signups not allowed|not allowed for otp/i.test(String(error.message))
      ? "We couldn't find an account for that email. Try Sign up."
      : (error.message || 'Could not send the code. Try again.'));
    return;
  }
  if (resend) { set_inline_msg('Code sent again.'); return; }
  render_auth_code();
}

async function auth_verify_code() {
  const token = (document.getElementById('auth-code')?.value || '').trim();
  if (!/^\d{6,10}$/.test(token)) { set_inline_msg('Enter the 6 to 10 digit code from your email.'); return; }
  const btn = document.getElementById('auth-verify-btn');
  if (btn) btn.disabled = true;
  const { error } = await window.SB.verifyOtpCode(auth_email, token);
  if (error) {
    if (btn) btn.disabled = false;
    set_inline_msg('That code did not work. Check it and try again, or resend a new one.');
    return;
  }
  await after_sign_in();
}

function is_auth_error(error) {
  return /jwt|not_authenticated|not authenticated/i.test(String(error?.message || error || ''));
}

async function after_sign_in() {
  show_loading('Signing you in…');
  await window.SB.ensureMyPlayer();
  let { data: rows, error } = await window.SB.myLeagues();
  if (error && is_auth_error(error) && await window.SB.refreshSession()) {
    ({ data: rows, error } = await window.SB.myLeagues());
  }
  if (error) {
    if (is_auth_error(error)) { show_auth(); return; }
    show_boot_error(error.message || 'Could not load your leagues.', 'after_sign_in()');
    return;
  }
  state.my_leagues = rows;
  const saved = read_saved_league();
  const newest = rows.reduce((best, r) => (!best || r.season_id > best.season_id || (r.season_id === best.season_id && r.league_id > best.league_id)) ? r : best, null);
  const kept = saved ? rows.find(r => r.league_id === saved.leagueId) : null;
  const pick = kept && newest && kept.season_id >= newest.season_id ? kept : newest;
  if (!pick) { clear_saved_league(); show_join(); return; }
  await enter_league(league_session_from_row(pick));
}

function show_join() {
  if (state.sample && typeof window.reset_chat === 'function') window.reset_chat();
  state.sample = false;
  state.leagueSession = null;
  set_phase('join');
  render_join();
  window.SB.myLeagues().then(({ data }) => {
    if (data && state.phase === 'join') { state.my_leagues = data; render_join(true); }
  });
}

function render_join(keep_input) {
  const typed = keep_input ? (document.getElementById('join-code-input')?.value || '') : '';
  show_screen('screen-join');
  const mine = state.my_leagues.map(l => `
    <button class="tp_row" onclick="enter_my_league(${Number(l.league_id)})">
      <span class="tp_row_name">${esc_html(l.league_name)}</span><span class="tp_row_go">Open</span>
    </button>`).join('');
  document.getElementById('screen-join').innerHTML = `
    <div class="join-screen">
      <div class="join-title">Join a league</div>
      <p class="auth_hint">Enter the league code from your commissioner.</p>
      <input id="join-code-input" class="join-field join_code" type="text" placeholder="League code"
        autocapitalize="characters" autocorrect="off" autocomplete="off" maxlength="24" value="${esc_html(typed)}"
        onkeydown="if(event.key==='Enter')join_with_code()" />
      <div id="inline-msg" class="auth_msg"></div>
      <button id="join-btn" class="btn btn-primary" style="width:100%" onclick="join_with_code()">Join league</button>
      ${mine ? '' : '<button class="btn" style="width:100%" onclick="enter_sample()">Join later: explore a sample league</button>'}
      ${mine ? `<div class="section-label" style="align-self:stretch;padding:8px 0 0">YOUR LEAGUES</div>
        <div style="align-self:stretch">${mine}</div>` : ''}
      <button class="link-btn" onclick="renderMeatballSection('create-league')">Create a league</button>
    </div>`;
}

async function join_with_code() {
  const code = (document.getElementById('join-code-input')?.value || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!code) { set_inline_msg('Enter your league code.'); return; }
  const btn = document.getElementById('join-btn');
  if (btn) btn.disabled = true;
  const { data, error } = await window.SB.joinLeagueByCode(code);
  if (error) {
    if (btn) btn.disabled = false;
    if (is_auth_error(error)) { show_auth(); return; }
    const msg = String(error.message || '');
    set_inline_msg(/invalid_code/.test(msg)
      ? "We couldn't find a league with that code. Check it with your commissioner."
      : (msg || 'Could not join. Try again.'));
    return;
  }
  if (typeof window.reset_team_status === 'function') window.reset_team_status();
  await enter_league(league_session_from_row(data));
}

function enter_my_league(league_id) {
  const row = state.my_leagues.find(l => l.league_id === league_id);
  if (row) enter_league(league_session_from_row(row));
}

async function enter_league(session) {
  pending_league = session;
  start_league_session(session);
  show_loading('Loading your league…');
  const ok = await window.SB.refreshData();
  if (!ok) { show_boot_error('The league data could not be loaded. Check your connection and try again.', 'retry_enter_league()'); return; }
  try {
    await window.load_team_status();
  } catch (e) {
    show_boot_error('Your team status could not be loaded. Check your connection and try again.', 'retry_enter_league()');
    return;
  }
  const { data: owner_code } = await window.SB.leagueJoinCode(session.leagueId);
  state.league_owner = !!owner_code;
  state.league_code = owner_code || null;
  pending_league = null;
  if (team_needed() && !is_league_manager() && !season_finished()) show_gate();
  else {
    show_app('leaderboard');
    if (season_finished() && typeof window.prompt_link_past === 'function') window.prompt_link_past();
  }
}

function retry_enter_league() {
  if (pending_league) enter_league(pending_league);
  else after_sign_in();
}

function team_needed() {
  return ['needs_team', 'no_profile'].includes(my_team_status());
}

function show_gate() {
  set_phase('gate');
  show_screen('screen-settings');
  window.render_team_picker(document.getElementById('screen-settings'));
}

function show_app(tab) {
  state.queens = SHOW_QUEENS.map(q => ({ ...q }));
  state.viewingPlayer = default_viewing_player();
  setupTabListeners();
  set_phase('app');
  switchTab(tab || 'leaderboard');
}

window.on_gate_cleared = function on_gate_cleared() {
  if (state.phase !== 'gate') return;
  showToast('🔒 Team locked in. Welcome in!');
  show_app('myteam');
};

window.on_team_changed = async function on_team_changed() {
  try { await window.load_team_status(); } catch (e) { /* banner keeps last known state */ }
  update_team_banner();
  const me = current_player();
  if (me) state.viewingPlayer = me.id;
  if (state.phase === 'app') renderAll();
};

window.on_auth_signed_out = function on_auth_signed_out() {
  if (state.phase === 'auth') return;
  reset_local_state();
  show_auth();
};

async function sign_out() {
  closeMeatballMenu();
  await window.SB.signOut();
  reset_local_state();
  auth_email = '';
  auth_first = '';
  auth_last = '';
  show_auth();
}

function switch_league() {
  closeMeatballMenu();
  clear_saved_league();
  show_join();
}

function go_home() {
  if (state.phase === 'join') { render_join(); return; }
  if (state.phase === 'gate') { show_gate(); return; }
  if (state.phase === 'app') { switchTab(state.currentTab || 'leaderboard'); return; }
}

async function boot() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(err => console.warn('SW registration failed:', err));
  }
  setupTabListeners();
  try { navigator.storage?.persist?.(); } catch (e) { /* non-fatal */ }

  if (!window.SUPABASE_CONFIG?.url) {
    state.leagueSession = { leagueId: 1, seasonId: 1, leagueName: 'Demo League' };
    show_app('leaderboard');
    return;
  }

  show_loading('Loading…');
  try {
    if (!window.SB.client()) throw new Error('Supabase client unavailable');
    await window.SB.init();
  } catch (e) {
    show_boot_error('We could not reach the server. Check your connection and try again.', 'boot()');
    return;
  }
  if (!window.SB.getSession()) { clear_saved_league(); show_auth(); return; }
  await after_sign_in();
}

document.addEventListener('DOMContentLoaded', boot);
