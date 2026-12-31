(function team_picker_module() {
  const max_queens = 5;
  let cache = { uid: null, player: undefined, team: null };
  let ctx = null;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function toast(msg) {
    if (typeof window.showToast === 'function') window.showToast(msg);
  }

  function get_session() {
    return window.SB && window.SB.getSession ? window.SB.getSession() : null;
  }

  function league_ctx() {
    const ls = (typeof state !== 'undefined' && state.leagueSession) || null;
    return {
      league_id: ls ? ls.leagueId : 1,
      season_id: ls ? ls.seasonId : 1,
    };
  }

  function initials(name) {
    const parts = String(name || '?').trim().split(/\s+/);
    return ((parts[0] || '?')[0] + (parts[1] ? parts[1][0] : '')).toUpperCase();
  }

  function dot(q, cls) {
    return `<span class="tp_dot ${cls || ''}" style="${esc(window.dot_bg ? window.dot_bg(q, q.color || '#FF1493') : 'background:' + (q.color || '#FF1493'))}">${esc(initials(q.name))}</span>`;
  }

  function error_text(err) {
    const raw = String((err && (err.message || err.details)) || err || '');
    const map = {
      duplicate_team: 'Another player already has this exact team with the same winner pick. Change one queen or your winner pick.',
      teams_locked: 'Teams are locked for this season. Ask the commissioner.',
      already_submitted: 'You already submitted a team. It is locked.',
      no_player_profile: 'You need a player profile first.',
      not_authenticated: 'Please sign in again.',
      invalid_queens: 'Pick exactly 5 different queens from this season.',
      invalid_winner: 'Pick a winner from this season\'s cast.',
      invalid_league: 'This league was not found.',
      player_unavailable: 'That player was already claimed by someone else.',
      already_has_profile: 'You already have a player profile.',
    };
    for (const k of Object.keys(map)) if (raw.includes(k)) return { code: k, text: map[k] };
    if (/failed to fetch|network|load failed|timeout/i.test(raw)) {
      return { code: 'network', text: 'Network error. Nothing was submitted - check your connection and try again.' };
    }
    return { code: 'unknown', text: raw || 'Something went wrong. Please try again.' };
  }

  async function load_status() {
    const session = get_session();
    const sb = window.SB && window.SB.client && window.SB.client();
    if (!session || !sb) { cache = { uid: null, player: undefined, team: null }; return cache; }
    const uid = session.user.id;
    const { data: player, error: pe } = await sb.from('players')
      .select('id,display_name,drag_name,real_label,is_admin,auth_id').eq('auth_id', uid).maybeSingle();
    if (pe) throw pe;
    let team = null;
    if (player) {
      const { league_id } = league_ctx();
      const { data: t, error: te } = await sb.from('team_submissions')
        .select('*').eq('player_id', player.id).eq('league_id', league_id).maybeSingle();
      if (te) throw te;
      team = t || null;
    }
    cache = { uid, player: player || null, team };
    return cache;
  }

  window.load_team_status = load_status;

  window.reset_team_status = function reset_team_status() {
    cache = { uid: null, player: undefined, team: null };
    ctx = null;
  };

  window.my_player_profile = function my_player_profile() {
    const session = get_session();
    return session && cache.uid === session.user.id ? cache.player || null : null;
  };

  window.refresh_team_status = async function refresh_team_status() {
    try { await load_status(); } catch (e) { /* status stays as last known */ }
    return window.my_team_status();
  };

  window.my_team_status = function my_team_status() {
    if (typeof state !== 'undefined' && state.sample) return 'locked';
    const session = get_session();
    if (!session) return 'signed_out';
    const uid = session.user.id;
    if (cache.uid === uid) {
      if (cache.player === null) return 'no_profile';
      if (cache.team) return 'locked';
    }
    const me = window.SB.getCurrentPlayer && window.SB.getCurrentPlayer();
    if (me && Array.isArray(me.team) && me.team.length) return 'locked';
    if (typeof LEAGUE_PLAYERS !== 'undefined' && LEAGUE_PLAYERS.some(p => p._authId === uid)) return 'locked';
    return 'needs_team';
  };

  function cast() {
    return (typeof SHOW_QUEENS !== 'undefined' ? SHOW_QUEENS : []).slice();
  }

  function queen_by_id(id) {
    return cast().find(q => q.id === id) || { id, name: 'Queen ' + id, color: '#888' };
  }

  function teams_locked() {
    return typeof SEASON_CONFIG !== 'undefined' && !!SEASON_CONFIG.teamsLocked;
  }

  function gate_active() {
    return typeof state !== 'undefined' && state.phase === 'gate';
  }

  function gate_notice() {
    return gate_active()
      ? '<div class="tp_gate_notice">⚠️ You can only submit your team once, so pick wisely!</div>' : '';
  }

  function header(title) {
    return `<div class="screen-header">
      ${gate_active() ? '' : '<button class="back-btn" data-act="back">←</button>'}
      <div class="screen-title">${esc(title)}</div>
    </div>`;
  }

  function wrap(el, title, body) {
    el.innerHTML = `<div class="team_picker">${header(title)}${gate_notice()}<div class="tp_body">${body}</div></div>`;
  }

  function bind(el, handlers) {
    el.onclick = function (ev) {
      const t = ev.target.closest('[data-act]');
      if (!t || !el.contains(t)) return;
      const fn = handlers[t.dataset.act];
      if (fn) fn(t, ev);
    };
  }

  function go_back() {
    if (typeof backToMain === 'function') backToMain();
  }

  function view_signed_out(el) {
    wrap(el, 'Pick my team', `
      <div class="tp_card tp_center">
        <div class="tp_big">🔐</div>
        <div class="tp_h">Sign in first</div>
        <p class="tp_sub">Tap the ⋮ menu, then Account, and sign in with your email. Then come back here to pick your team.</p>
      </div>`);
    bind(el, { back: go_back });
  }

  function view_message(el, title, msg) {
    wrap(el, title, `<div class="tp_card tp_center"><p class="tp_sub">${esc(msg)}</p>
      <button class="btn tp_btn" data-act="retry">Try again</button></div>`);
    bind(el, { back: go_back, retry: () => window.render_team_picker(el) });
  }

  async function view_who(el) {
    wrap(el, 'Who are you?', `<div class="tp_card tp_center"><p class="tp_sub">Loading players...</p></div>`);
    bind(el, { back: go_back });
    const sb = window.SB.client();
    let list = [];
    let err = null;
    try {
      const { data, error } = await sb.rpc('unclaimed_players');
      if (error) err = error; else list = data || [];
    } catch (e) { err = e; }

    const rows = list.map(p => `
      <button class="tp_row" data-act="claim" data-id="${esc(p.id)}" data-name="${esc(p.display_name)}">
        <span class="tp_dot tp_dot_sm">${esc(initials(p.display_name))}</span>
        <span class="tp_row_name">${esc(p.display_name)}</span>
        <span class="tp_row_go">This is me</span>
      </button>`).join('');

    wrap(el, 'Who are you?', `
      <p class="tp_sub">Link your login to your player in this league, or join as new.</p>
      ${err ? `<div class="tp_alert">${esc(error_text(err).text)}</div>` : ''}
      ${rows ? `<div class="tp_section">EXISTING PLAYERS</div><div class="tp_list">${rows}</div>`
             : (err ? '' : '<div class="tp_card tp_center"><p class="tp_sub">No unclaimed players found.</p></div>')}
      <div class="tp_section">NEW HERE</div>
      <div class="tp_card">
        <input id="tp_new_name" class="join-field tp_input" type="text" maxlength="40" placeholder="Your display name" />
        <button class="btn btn-primary tp_btn" data-act="new_player">I'm new</button>
      </div>`);

    bind(el, {
      back: go_back,
      claim: async (t) => {
        if (!confirm(`Link your login to "${t.dataset.name}"? Only do this if it is you.`)) return;
        t.disabled = true;
        try {
          const { error } = await sb.rpc('claim_player', { p_player_id: t.dataset.id });
          if (error) throw error;
          toast('✅ Linked to ' + t.dataset.name);
          await after_profile_change(el);
        } catch (e) {
          t.disabled = false;
          toast('❌ ' + error_text(e).text);
        }
      },
      new_player: async (t) => {
        const name = (el.querySelector('#tp_new_name').value || '').trim();
        if (!name) { toast('Enter a display name'); return; }
        t.disabled = true;
        try {
          const { error } = await sb.rpc('ensure_player', { p_display_name: name });
          if (error) throw error;
          toast('✅ Welcome, ' + name);
          await after_profile_change(el);
        } catch (e) {
          t.disabled = false;
          toast('❌ ' + error_text(e).text);
        }
      },
    });
  }

  async function after_profile_change(el) {
    try { if (window.SB.refreshData) await window.SB.refreshData(); } catch (e) { /* non-fatal */ }
    if (typeof window.renderAll === 'function' && !el.isConnected) window.renderAll();
    window.render_team_picker(el);
  }

  function team_card(team, is_admin_view) {
    const ids = team.queen_ids || [];
    const rows = ids.map(id => {
      const q = queen_by_id(id);
      const is_w = team.winner_pick === id;
      return `<div class="tp_row tp_row_static">${dot(q)}<span class="tp_row_name">${esc(q.name)}</span>${is_w ? '<span class="tp_crown">👑 winner</span>' : ''}${q.eliminated ? '<span class="tp_out">out</span>' : ''}</div>`;
    }).join('');
    let extra = '';
    if (team.winner_pick && !ids.includes(team.winner_pick)) {
      const w = queen_by_id(team.winner_pick);
      extra = `<div class="tp_section">WINNER PICK</div><div class="tp_list"><div class="tp_row tp_row_static">${dot(w)}<span class="tp_row_name">${esc(w.name)}</span><span class="tp_crown">👑 winner</span></div></div>`;
    }
    return `<div class="tp_list">${rows}</div>${extra}`;
  }

  function view_locked(el, c) {
    const is_admin = !!(c.player && c.player.is_admin);
    wrap(el, 'My team', `
      <div class="tp_lock_badge">🔒 Locked${teams_locked() ? ' · season locked' : ''}</div>
      <p class="tp_sub">${esc(c.player.display_name)}, your team is submitted and can't be changed.</p>
      ${team_card(c.team)}
      ${is_admin ? `<div class="tp_section">COMMISSIONER</div>
        <div class="tp_card">
          <button class="btn tp_btn" data-act="admin_edit">Edit team</button>
          <button class="btn btn-danger tp_btn" data-act="admin_reset">Delete team</button>
        </div>` : ''}`);
    bind(el, {
      back: go_back,
      admin_edit: () => start_picker(el, c, true),
      admin_reset: async () => {
        if (!confirm('Delete this team? The player can pick again.')) return;
        try {
          const { error } = await window.SB.client().from('team_submissions').delete().eq('id', c.team.id);
          if (error) throw error;
          toast('🗑 Team deleted');
          await refresh_app();
          window.render_team_picker(el);
        } catch (e) { toast('❌ ' + error_text(e).text); }
      },
    });
  }

  async function refresh_app() {
    try { if (window.SB.refreshData) await window.SB.refreshData(); } catch (e) { /* non-fatal */ }
    if (typeof window.renderAll === 'function' && !gate_active()) window.renderAll();
    if (typeof window.on_team_changed === 'function' && !gate_active()) window.on_team_changed();
  }

  function start_picker(el, c, editing) {
    const prev = editing && c.team ? c.team : null;
    ctx = {
      el, c, editing: !!editing, step: 'pick', query: '',
      selected: prev ? prev.queen_ids.slice() : [],
      winner: prev ? prev.winner_pick : null,
      busy: false, msg: '',
    };
    draw_picker();
  }

  function others_have_team(ids, winner) {
    if (typeof LEAGUE_PLAYERS === 'undefined') return false;
    const key = ids.slice().sort((a, b) => a - b).join(',');
    const mine = ctx.c.player && ctx.c.player.id;
    return LEAGUE_PLAYERS.some(p => p._uuid !== mine && Array.isArray(p.team) &&
      p.team.slice().sort((a, b) => a - b).join(',') === key && p.pickedWinner === winner);
  }

  function draw_picker() {
    const { el } = ctx;
    const steps = { pick: draw_pick, winner: draw_winner, review: draw_review };
    steps[ctx.step]();
  }

  function stepper(n) {
    const labels = ['Queens', 'Winner', 'Review'];
    return `<div class="tp_steps">${labels.map((l, i) => `<span class="tp_step ${i + 1 === n ? 'on' : ''} ${i + 1 < n ? 'done' : ''}">${i + 1}. ${l}</span>`).join('')}</div>`;
  }

  function draw_pick() {
    const { el, selected, query } = ctx;
    const q = query.trim().toLowerCase();
    const queens = cast().filter(x => !q || x.name.toLowerCase().includes(q));
    const full = selected.length >= max_queens;
    const grid = queens.map(x => {
      const on = selected.includes(x.id);
      const dis = !on && full;
      return `<button class="tp_q ${on ? 'on' : ''} ${dis ? 'dis' : ''}" data-act="toggle" data-id="${x.id}">
        ${dot(x, on ? 'tp_dot_on' : '')}<span class="tp_q_name">${esc(x.name)}</span>${on ? '<span class="tp_check">✓</span>' : ''}</button>`;
    }).join('');
    wrap(el, ctx.editing ? 'Edit team' : 'Pick my team', `
      ${stepper(1)}
      ${teams_locked() && !(ctx.c.player && ctx.c.player.is_admin) ? '<div class="tp_alert">Teams are locked for this season.</div>' : ''}
      <div class="tp_counter"><span class="tp_count ${full ? 'full' : ''}">${selected.length}/${max_queens}</span> queens selected</div>
      <input id="tp_search" class="join-field tp_input" type="search" placeholder="Search the cast" value="${esc(ctx.query)}" autocomplete="off" />
      <div class="tp_grid">${grid || '<p class="tp_sub">No queens match.</p>'}</div>
      <div class="tp_bar"><button class="btn btn-primary tp_btn" data-act="next" ${full ? '' : 'disabled'}>Next: choose winner</button></div>`);
    const inp = el.querySelector('#tp_search');
    inp.oninput = () => {
      ctx.query = inp.value;
      const pos = inp.selectionStart;
      draw_pick();
      const n = el.querySelector('#tp_search');
      n.focus(); n.setSelectionRange(pos, pos);
    };
    bind(el, {
      back: () => (ctx.editing ? window.render_team_picker(el) : go_back()),
      toggle: (t) => {
        const id = Number(t.dataset.id);
        const i = ctx.selected.indexOf(id);
        if (i >= 0) ctx.selected.splice(i, 1);
        else if (ctx.selected.length < max_queens) ctx.selected.push(id);
        else { toast('You already have 5 - remove one first'); return; }
        draw_pick();
      },
      next: () => { if (ctx.selected.length === max_queens) { ctx.step = 'winner'; draw_picker(); } },
    });
  }

  function draw_winner() {
    const { el, selected } = ctx;
    const mine = selected.map(queen_by_id);
    const rest = cast().filter(x => !selected.includes(x.id));
    const item = x => `<button class="tp_row ${ctx.winner === x.id ? 'on' : ''}" data-act="pick_winner" data-id="${x.id}">
      ${dot(x)}<span class="tp_row_name">${esc(x.name)}</span>${ctx.winner === x.id ? '<span class="tp_crown">👑</span>' : ''}</button>`;
    wrap(el, ctx.editing ? 'Edit team' : 'Pick my team', `
      ${stepper(2)}
      <p class="tp_sub">Who will win the season? Worth bonus points if you're right.</p>
      <div class="tp_section">YOUR QUEENS</div><div class="tp_list">${mine.map(item).join('')}</div>
      ${rest.length ? `<div class="tp_section">OTHER QUEENS</div><div class="tp_list">${rest.map(item).join('')}</div>` : ''}
      <div class="tp_bar tp_bar_2">
        <button class="btn tp_btn" data-act="prev">Back</button>
        <button class="btn btn-primary tp_btn" data-act="next" ${ctx.winner ? '' : 'disabled'}>Review</button>
      </div>`);
    bind(el, {
      back: () => { ctx.step = 'pick'; draw_picker(); },
      prev: () => { ctx.step = 'pick'; draw_picker(); },
      pick_winner: (t) => { ctx.winner = Number(t.dataset.id); ctx.msg = ''; draw_winner(); },
      next: () => { if (ctx.winner) { ctx.step = 'review'; draw_picker(); } },
    });
  }

  function draw_review() {
    const { el } = ctx;
    const dup = others_have_team(ctx.selected, ctx.winner);
    const team = { queen_ids: ctx.selected, winner_pick: ctx.winner };
    const admin = ctx.c.player && ctx.c.player.is_admin;
    wrap(el, ctx.editing ? 'Edit team' : 'Pick my team', `
      ${stepper(3)}
      ${team_card(team)}
      ${dup ? '<div class="tp_alert">Another player already has this exact team with the same winner pick. Go back and change a queen or your winner pick.</div>' : ''}
      ${ctx.msg ? `<div class="tp_alert">${esc(ctx.msg)}</div>` : ''}
      ${ctx.editing || admin ? '' : '<div class="tp_warn">⚠️ You can\'t change this after submitting.</div>'}
      <div class="tp_bar tp_bar_2">
        <button class="btn tp_btn" data-act="prev" ${ctx.busy ? 'disabled' : ''}>Back</button>
        <button class="btn btn-primary tp_btn" data-act="confirm" ${ctx.busy || dup ? 'disabled' : ''}>${ctx.busy ? 'Submitting...' : (ctx.editing ? 'Save changes' : 'Lock in my team')}</button>
      </div>`);
    bind(el, {
      back: () => { ctx.step = 'winner'; draw_picker(); },
      prev: () => { ctx.step = 'winner'; draw_picker(); },
      confirm: submit,
    });
  }

  async function submit() {
    if (ctx.busy) return;
    const { el, c } = ctx;
    const sb = window.SB.client();
    const { league_id } = league_ctx();
    const ids = ctx.selected.slice();
    const winner = ctx.winner;
    if (!ctx.editing && !(c.player && c.player.is_admin) &&
        !confirm('Submit this team? You can\'t change it after submitting.')) return;
    ctx.busy = true; ctx.msg = '';
    draw_review();
    try {
      let error;
      if (ctx.editing) {
        ({ error } = await sb.from('team_submissions')
          .update({ queen_ids: ids, winner_pick: winner }).eq('id', c.team.id));
      } else {
        ({ error } = await sb.rpc('submit_team', {
          p_league_id: league_id, p_queen_ids: ids, p_winner_pick: winner }));
      }
      if (error) throw error;
      toast(ctx.editing ? '✅ Team updated' : '🔒 Team locked in!');
      await refresh_app();
      ctx = null;
      window.render_team_picker(el);
    } catch (e) {
      const info = error_text(e);
      ctx.busy = false;
      if (info.code === 'network') {
        try {
          const fresh = await load_status();
          if (fresh.team && !ctx.editing) { toast('🔒 Team locked in!'); ctx = null; await refresh_app(); window.render_team_picker(el); return; }
        } catch (e2) { /* still offline */ }
      }
      ctx.msg = info.text;
      toast(info.code === 'duplicate_team' ? '❌ Duplicate team - see details' : '❌ ' + info.text);
      if (info.code === 'teams_locked' || info.code === 'already_submitted') {
        ctx = null; window.render_team_picker(el); return;
      }
      draw_review();
    }
  }

  window.render_team_picker = async function render_team_picker(el) {
    if (!el) return;
    ctx = null;
    const session = get_session();
    if (!session) { cache = { uid: null, player: undefined, team: null }; view_signed_out(el); return; }
    wrap(el, 'Pick my team', '<div class="tp_card tp_center"><p class="tp_sub">Loading...</p></div>');
    bind(el, { back: go_back });
    let c;
    try { c = await load_status(); } catch (e) {
      view_message(el, 'Pick my team', error_text(e).text); return;
    }
    if (!c.player) { await view_who(el); return; }
    if (c.team) {
      if (gate_active() && typeof window.on_gate_cleared === 'function') { window.on_gate_cleared(); return; }
      view_locked(el, c); return;
    }
    const admin = c.player.is_admin;
    if (teams_locked() && !admin) {
      wrap(el, 'Pick my team', `<div class="tp_card tp_center"><div class="tp_big">🔒</div>
        <div class="tp_h">Teams are locked</div>
        <p class="tp_sub">The commissioner locked this season, so new teams can't be submitted.</p>
        ${gate_active() ? '<button class="btn btn-primary tp_btn" data-act="skip">Continue to the app</button>' : ''}</div>`);
      bind(el, { back: go_back, skip: () => show_app('leaderboard') });
      return;
    }
    if (!cast().length) { view_message(el, 'Pick my team', 'The cast has not been loaded yet.'); return; }
    start_picker(el, c, false);
  };
})();
