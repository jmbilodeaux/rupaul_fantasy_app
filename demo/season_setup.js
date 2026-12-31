(function () {
  var template_queens = [
    'Athena Dion', 'Briar Blush', 'Ciara Myst', 'Darlene Mitchell', 'DD Fuego',
    'Discord Addams', 'Jane Don’t', 'Juicy Love Dion', 'Kenya Pleaser',
    'Mandy Mango', 'Mia Starr', 'Myki Meeks', 'Nini Coco', 'Vita VonTesse Starr'
  ];

  var template_rules = [
    { code: 'A', points: 5,  label: 'Mini challenge, top queen', short_label: 'Mini Win', emoji: '✨', accumulates: false, is_seasonal: false },
    { code: 'B', points: 3,  label: 'Safe, lip sync win', short_label: 'Safe/Lipsync', emoji: '💋', accumulates: false, is_seasonal: false },
    { code: 'C', points: 2,  label: 'Wig or clothing reveal', short_label: 'Wig/Reveal', emoji: '💇', accumulates: true, is_seasonal: false },
    { code: 'D', points: 10, label: 'Maxi challenge win', short_label: 'Maxi Win', emoji: '🏆', accumulates: false, is_seasonal: false },
    { code: 'E', points: 1,  label: 'Makes Ru laugh, acrobatic, winning besties', short_label: 'Ru Laugh', emoji: '😂', accumulates: true, is_seasonal: false },
    { code: 'F', points: -2, label: 'Relying on that body, loses wig or nip slip', short_label: 'Nip Slip', emoji: '😬', accumulates: false, is_seasonal: false },
    { code: 'G', points: -1, label: 'Feuding queens', short_label: 'Feuding', emoji: '👊', accumulates: false, is_seasonal: false },
    { code: 'H', points: 50, label: 'Winner picked as winner', short_label: 'Picked Winner', emoji: '👑', accumulates: false, is_seasonal: true },
    { code: 'I', points: 30, label: 'Winner on your team', short_label: 'Winner On Team', emoji: '⭐', accumulates: false, is_seasonal: true },
    { code: 'J', points: 25, label: 'Miss Congeniality on your team', short_label: 'Miss Congeniality', emoji: '💝', accumulates: false, is_seasonal: true },
    { code: 'K', points: 20, label: 'Makes the finale', short_label: 'Made Finale', emoji: '🎭', accumulates: false, is_seasonal: true }
  ];

  var palette = [
    '#FF6B9D', '#A78BFA', '#34D399', '#FB923C', '#F87171', '#60A5FA', '#FBBF24',
    '#F472B6', '#2DD4BF', '#C084FC', '#4ADE80', '#FB7185', '#38BDF8', '#E879F9',
    '#FACC15', '#818CF8', '#F97316', '#22D3EE', '#A3E635', '#EC4899', '#8B5CF6',
    '#14B8A6', '#EAB308', '#EF4444', '#3B82F6', '#D946EF', '#84CC16', '#F59E0B',
    '#06B6D4', '#10B981'
  ];

  var ss = null;

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function clone_rules(list) {
    return list.map(function (r) { return Object.assign({}, r); });
  }

  function next_color(queens) {
    var used = queens.map(function (q) { return q.color; });
    for (var i = 0; i < palette.length; i++) {
      if (used.indexOf(palette[i]) < 0) return palette[i];
    }
    return palette[queens.length % palette.length];
  }

  function known_names() {
    var out = template_queens.slice();
    var live = typeof SHOW_QUEENS !== 'undefined' && Array.isArray(SHOW_QUEENS) ? SHOW_QUEENS : [];
    live.forEach(function (q) {
      if (q && q.name && out.indexOf(q.name) < 0) out.push(q.name);
    });
    return out;
  }

  function current_season_id() {
    if (typeof state !== 'undefined' && state.leagueSession) return state.leagueSession.seasonId;
    return null;
  }

  function current_league_id() {
    if (typeof state !== 'undefined' && state.leagueSession) return state.leagueSession.leagueId;
    return null;
  }

  function live_rules() {
    var src = typeof SCORING_RULES !== 'undefined' ? SCORING_RULES : null;
    if (!src || !Object.keys(src).length) return clone_rules(template_rules);
    return Object.keys(src).sort().map(function (code) {
      var r = src[code];
      return {
        code: code, points: r.points, label: r.label || '',
        short_label: r.shortLabel || '', emoji: r.emoji || '',
        accumulates: !!r.accumulates, is_seasonal: !!(r.is_seasonal || r.seasonal)
      };
    });
  }

  function init_state(mode) {
    var live = typeof SHOW_QUEENS !== 'undefined' && Array.isArray(SHOW_QUEENS) ? SHOW_QUEENS : [];
    var cfg = typeof SEASON_CONFIG !== 'undefined' ? SEASON_CONFIG : {};
    ss = {
      mode: mode, step: mode === 'league' ? 0 : 1, busy: false, error: '', done: null,
      league_name: '', league_code: mode === 'league' && typeof _generateJoinCode === 'function' ? _generateJoinCode() : '',
      name: mode === 'edit' ? (cfg.name || '') : 'RuPaul’s Drag Race',
      total: mode === 'edit' ? (cfg.totalEpisodes || 16) : 16,
      queens: [], removed: [],
      rules: mode === 'edit' ? live_rules() : clone_rules(template_rules),
      attach_league: true
    };
    if (mode === 'edit') {
      ss.queens = live.map(function (q) {
        return { id: q.id, name: q.name, color: q.color || q.ui_color || palette[0], is_new: false };
      });
      ss.orig_name = ss.name;
      ss.orig_total = ss.total;
    }
  }

  function split_names(text) {
    return String(text || '').split(/[\n,;]+/).map(function (s) { return s.trim(); }).filter(Boolean);
  }

  function add_queen_names(names) {
    var added = 0;
    names.forEach(function (n) {
      var exists = ss.queens.some(function (q) { return q.name.toLowerCase() === n.toLowerCase(); });
      if (exists || n.length > 60 || ss.queens.length >= 30) return;
      ss.queens.push({ name: n, color: next_color(ss.queens), is_new: true });
      added++;
    });
    return added;
  }

  function validate_league() {
    var name = ss.league_name.trim();
    if (!name || name.length > 80) return 'League name is required (80 characters max).';
    if (!/^[A-Z0-9_-]{4,20}$/.test(ss.league_code.trim().toUpperCase())) {
      return 'The join code needs 4 to 20 letters, numbers, dashes or underscores.';
    }
    return '';
  }

  function validate_cast() {
    var name = ss.name.trim();
    if (!name || name.length > 80) return 'Season name is required (80 characters max).';
    var total = Number(ss.total);
    if (!Number.isInteger(total) || total < 1 || total > 40) return 'Episodes must be a whole number from 1 to 40.';
    if (ss.mode === 'edit' && total < (typeof SEASON_CONFIG !== 'undefined' ? SEASON_CONFIG.airedEpisodes || 0 : 0)) {
      return 'Episodes cannot be fewer than already aired.';
    }
    if (ss.queens.length < 3) return 'Add at least 3 queens.';
    if (ss.queens.length > 30) return 'At most 30 queens.';
    return '';
  }

  function validate_rules() {
    if (!ss.rules.length) return 'Add at least one scoring code.';
    var seen = {};
    for (var i = 0; i < ss.rules.length; i++) {
      var r = ss.rules[i];
      var code = String(r.code || '').trim().toUpperCase();
      if (!/^[A-Z]$/.test(code)) return 'Each code must be a single letter A-Z.';
      if (seen[code]) return 'Duplicate code ' + code + '.';
      seen[code] = true;
      var pts = Number(r.points);
      if (r.points === '' || !Number.isInteger(pts) || pts < -100 || pts > 100) {
        return 'Code ' + code + ': points must be a whole number from -100 to 100.';
      }
      if (!String(r.label || '').trim() || String(r.label).length > 120) return 'Code ' + code + ': label is required.';
    }
    return '';
  }

  function rules_payload() {
    return ss.rules.map(function (r, i) {
      return {
        code: String(r.code).trim().toUpperCase(), points: Number(r.points),
        label: String(r.label).trim(), short_label: String(r.short_label || '').trim(),
        emoji: String(r.emoji || '').trim(), accumulates: !!r.accumulates,
        is_seasonal: !!r.is_seasonal, sort_order: i + 1
      };
    });
  }

  function queens_payload(list) {
    return list.map(function (q) { return { name: q.name, ui_color: q.color }; });
  }

  function err_text(e) {
    var m = (e && (e.message || e.error_description)) || String(e);
    var map = {
      not_admin: 'Only the commissioner can do this.',
      not_authenticated: 'Please sign in again.',
      duplicate_queen_name: 'Two queens share a name.',
      queen_in_use: 'A queen already on a team or with scores cannot be removed.',
      too_few_queens: 'A season needs at least 3 queens.',
      invalid_total_episodes: 'Episode count is not allowed.',
      invalid_rule_points: 'Points must be whole numbers from -100 to 100.',
      duplicate_rule_code: 'Duplicate scoring code.',
      invalid_rule_code: 'Scoring codes must be single letters.',
      invalid_league: 'League not found.',
      code_taken: 'That join code is taken. Pick another.',
      invalid_code_format: 'The join code needs 4 to 20 letters, numbers, dashes or underscores.',
      invalid_queen_count: 'A season needs 3 to 30 queens.',
      create_league_with_season: 'The league setup update has not been applied to the database yet.'
    };
    var key = Object.keys(map).filter(function (k) { return String(m).indexOf(k) >= 0; })[0];
    return key ? map[key] : m;
  }

  async function submit_new() {
    var sb = window.SB.client();
    if (!sb) throw new Error('Supabase not configured');
    var league_id = ss.attach_league ? current_league_id() : null;
    var res = await sb.rpc('create_season', {
      p_name: ss.name.trim(), p_total_episodes: Number(ss.total),
      p_queens: queens_payload(ss.queens), p_rules: rules_payload(),
      p_league_id: league_id
    });
    if (res.error) throw res.error;
    return res.data;
  }

  async function submit_league() {
    var sb = window.SB.client();
    if (!sb) throw new Error('Supabase not configured');
    var code = ss.league_code.trim().toUpperCase();
    var res = await sb.rpc('create_league_with_season', {
      p_name: ss.league_name.trim(), p_join_code: code,
      p_season_name: ss.name.trim(), p_total_episodes: Number(ss.total),
      p_queens: queens_payload(ss.queens), p_rules: rules_payload()
    });
    if (res.error) throw res.error;
    var row = Array.isArray(res.data) ? res.data[0] : res.data;
    if (!row) throw new Error('League was not created');
    return { league_id: row.league_id, season_id: row.season_id, name: row.league_name, code: row.join_code || code };
  }

  async function submit_edit() {
    var sb = window.SB.client();
    if (!sb) throw new Error('Supabase not configured');
    var season_id = current_season_id();
    var league_id = current_league_id();
    var res;
    if (ss.name.trim() !== ss.orig_name || Number(ss.total) !== ss.orig_total) {
      res = await sb.rpc('update_season', {
        p_season_id: season_id, p_name: ss.name.trim(), p_total_episodes: Number(ss.total)
      });
      if (res.error) throw res.error;
    }
    for (var i = 0; i < ss.removed.length; i++) {
      res = await sb.rpc('remove_season_queen', { p_queen_id: ss.removed[i] });
      if (res.error) throw res.error;
    }
    var fresh = ss.queens.filter(function (q) { return q.is_new; });
    if (fresh.length) {
      res = await sb.rpc('add_season_queens', { p_season_id: season_id, p_queens: queens_payload(fresh) });
      if (res.error) throw res.error;
    }
    if (league_id) {
      res = await sb.rpc('set_league_rules', { p_league_id: league_id, p_rules: rules_payload() });
      if (res.error) throw res.error;
    }
    return season_id;
  }

  function header_html(back_action) {
    return '<div class="screen-header">' +
      '<button class="back-btn" data-act="' + back_action + '">←</button>' +
      '<div class="screen-title">' + (ss && ss.mode === 'league' ? 'Create a league' : 'Season setup') + '</div></div>';
  }

  function steps_html() {
    var league = ss.mode === 'league';
    var labels = league ? ['League', 'Cast', 'Scoring', 'Review'] : ['Cast', 'Scoring', 'Review'];
    return '<div class="ss_steps">' + labels.map(function (l, i) {
      var n = i + (league ? 0 : 1);
      var cls = n === ss.step ? ' ss_on' : (n < ss.step ? ' ss_past' : '');
      return '<div class="ss_step' + cls + '"><span>' + (i + 1) + '</span>' + l + '</div>';
    }).join('') + '</div>';
  }

  function error_html() {
    return ss.error ? '<div class="ss_error" role="alert">' + esc(ss.error) + '</div>' : '';
  }

  function league_html() {
    return '<div class="ss_card">' +
      '<label class="ss_label" for="ss_lname">League name</label>' +
      '<input id="ss_lname" class="ss_input" maxlength="80" placeholder="e.g. Office Drag League" value="' + esc(ss.league_name) + '">' +
      '<label class="ss_label" for="ss_lcode">Join code</label>' +
      '<input id="ss_lcode" class="ss_input" maxlength="20" autocapitalize="characters" autocorrect="off" value="' + esc(ss.league_code) + '">' +
      '<div class="ss_hint">Players enter this code after signing in to join. You can change it now.</div></div>' +
      '<div class="ss_card ss_hint">Next you will add the cast and scoring for this league\'s season, so it is ready to play as soon as you create it.</div>';
  }

  function cast_html() {
    var cap = ss.mode === 'edit'
      ? 'Existing queens are locked in place. You can add new queens or remove ones with no scores or teams.'
      : 'Type a name and pick from the suggestions, or paste a whole list.';
    var rows = ss.queens.map(function (q, i) {
      return '<div class="ss_queen">' +
        '<span class="ss_dot" style="background:' + esc(q.color) + '"></span>' +
        '<span class="ss_qname">' + esc(q.name) + '</span>' +
        '<button class="ss_icon" data-act="up" data-i="' + i + '" aria-label="Move up"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
        '<button class="ss_icon" data-act="down" data-i="' + i + '" aria-label="Move down"' + (i === ss.queens.length - 1 ? ' disabled' : '') + '>↓</button>' +
        '<button class="ss_icon ss_del" data-act="remove" data-i="' + i + '" aria-label="Remove">✕</button></div>';
    }).join('');
    var options = known_names().map(function (n) { return '<option value="' + esc(n) + '"></option>'; }).join('');
    return '<div class="ss_card">' +
      '<label class="ss_label" for="ss_name">Season name</label>' +
      '<input id="ss_name" class="ss_input" maxlength="80" value="' + esc(ss.name) + '">' +
      '<label class="ss_label" for="ss_total">Total episodes</label>' +
      '<input id="ss_total" class="ss_input ss_short" type="number" min="1" max="40" value="' + esc(ss.total) + '">' +
      '<div class="ss_hint">Not sure how many yet? 16 is typical. You can add episodes any time from the Episodes tab.</div></div>' +
      '<div class="ss_card"><div class="ss_label">Queens (' + ss.queens.length + ')</div>' +
      '<div class="ss_hint">' + cap + '</div>' +
      '<div class="ss_row"><input id="ss_add" class="ss_input" list="ss_names" placeholder="Add a queen" autocomplete="off" maxlength="60">' +
      '<button class="btn" data-act="add_one">Add</button></div>' +
      '<datalist id="ss_names">' + options + '</datalist>' +
      '<details class="ss_paste"><summary>Paste many</summary>' +
      '<textarea id="ss_bulk" class="ss_input" rows="4" placeholder="One per line or comma-separated"></textarea>' +
      '<div class="ss_row"><button class="btn" data-act="add_bulk">Add pasted</button>' +
      (ss.mode !== 'edit' ? '<button class="btn" data-act="add_template">Use template cast</button>' : '') +
      '</div></details>' +
      '<div class="ss_queens">' + (rows || '<div class="ss_hint">No queens yet.</div>') + '</div></div>';
  }

  function rules_html() {
    var rows = ss.rules.map(function (r, i) {
      return '<div class="ss_rule" data-i="' + i + '">' +
        '<div class="ss_row">' +
        '<input class="ss_input ss_code" data-f="code" maxlength="1" value="' + esc(r.code) + '" aria-label="Code">' +
        '<input class="ss_input ss_pts" data-f="points" type="number" step="1" min="-100" max="100" value="' + esc(r.points) + '" aria-label="Points">' +
        '<input class="ss_input ss_emoji" data-f="emoji" maxlength="8" value="' + esc(r.emoji) + '" aria-label="Emoji">' +
        '<button class="ss_icon ss_del" data-act="del_rule" data-i="' + i + '" aria-label="Remove rule">✕</button></div>' +
        '<input class="ss_input" data-f="label" maxlength="120" value="' + esc(r.label) + '" placeholder="Label" aria-label="Label">' +
        '<input class="ss_input" data-f="short_label" maxlength="40" value="' + esc(r.short_label) + '" placeholder="Short label" aria-label="Short label">' +
        '<div class="ss_row ss_checks">' +
        '<label><input type="checkbox" data-f="accumulates"' + (r.accumulates ? ' checked' : '') + '> Stacks per episode</label>' +
        '<label><input type="checkbox" data-f="is_seasonal"' + (r.is_seasonal ? ' checked' : '') + '> Season bonus</label></div></div>';
    }).join('');
    var note = ss.mode === 'edit' && !current_league_id()
      ? '<div class="ss_hint">No active league: rule changes cannot be saved.</div>' : '';
    return '<div class="ss_card"><div class="ss_label">Scoring codes</div>' +
      '<div class="ss_hint">Prefilled from the scoresheet template. Edit anything.</div>' + note +
      '<div id="ss_rules">' + rows + '</div>' +
      '<div class="ss_row"><button class="btn" data-act="add_rule">+ Add code</button>' +
      '<button class="btn" data-act="reset_rules">Reset to template defaults</button></div></div>';
  }

  function review_html() {
    var rules = ss.rules.map(function (r) {
      return '<div class="ss_rev_row"><span>' + esc(r.code) + ' ' + esc(r.emoji) + ' ' + esc(r.short_label || r.label) +
        '</span><b class="' + (Number(r.points) < 0 ? 'ss_neg' : 'ss_pos') + '">' + (Number(r.points) > 0 ? '+' : '') + esc(r.points) + '</b></div>';
    }).join('');
    var attach = ss.mode === 'new' && current_league_id()
      ? '<label class="ss_check"><input type="checkbox" id="ss_attach"' + (ss.attach_league ? ' checked' : '') +
        '> Switch my league to this season and apply these rules</label>' : '';
    var league_card = ss.mode === 'league'
      ? '<div class="ss_card"><div class="ss_label">' + esc(ss.league_name) + '</div>' +
        '<div class="ss_hint">Join code: <b>' + esc(ss.league_code.trim().toUpperCase()) + '</b></div></div>' : '';
    return league_card + '<div class="ss_card"><div class="ss_label">' + esc(ss.name) + '</div>' +
      '<div class="ss_hint">' + esc(ss.total) + ' episodes · ' + ss.queens.length + ' queens</div>' +
      '<div class="ss_chips">' + ss.queens.map(function (q) {
        return '<span class="ss_chip"><i style="background:' + esc(q.color) + '"></i>' + esc(q.name) + '</span>';
      }).join('') + '</div></div>' +
      '<div class="ss_card"><div class="ss_label">Scoring</div>' + rules + '</div>' + attach;
  }

  function done_html() {
    if (ss.done.mode === 'league') {
      return '<div class="ss_card ss_done"><div class="ss_big">✅</div>' +
        '<div class="ss_label">League created</div>' +
        '<div class="ss_hint">' + esc(ss.done.name) + '</div>' +
        '<div class="code_display">' + esc(ss.done.code) + '</div>' +
        '<ol class="ss_next"><li>Share this code. Players sign in, enter it, and pick their own team once.</li>' +
        '<li>Teams stay open until you lock them.</li></ol>' +
        '<button class="btn" data-act="copy_code">Copy code</button>' +
        '<button class="btn btn-primary" data-act="open_league">Open league</button></div>';
    }
    var created = ss.done.mode === 'new';
    return '<div class="ss_card ss_done"><div class="ss_big">✅</div>' +
      '<div class="ss_label">' + (created ? 'Season created' : 'Season updated') + '</div>' +
      '<ol class="ss_next"><li>Share the league code; players now pick their teams.</li>' +
      '<li>Once everyone has picked, lock teams before episode 1.</li></ol>' +
      (ss.done.msg ? '<div class="ss_error" role="alert">' + esc(ss.done.msg) + '</div>' : '') +
      '<button class="btn btn-primary" data-act="lock_teams">Lock teams now</button>' +
      '<button class="btn" data-act="finish">Done</button></div>';
  }

  function chooser_html() {
    var has_live = current_season_id() != null;
    return '<div class="ss_card"><div class="ss_label">What would you like to do?</div>' +
      '<button class="btn btn-primary ss_wide" data-act="start_new">Set up a new season</button>' +
      (has_live ? '<button class="btn ss_wide" data-act="start_edit">Edit current season</button>' : '') + '</div>';
  }

  function footer_html() {
    var last = ss.step === 3;
    var label = ss.mode === 'edit' ? 'Save changes' : ss.mode === 'league' ? 'Create league' : 'Create season';
    var first = ss.mode === 'league' ? 0 : 1;
    return '<div class="ss_foot">' +
      '<button class="btn" data-act="prev"' + (ss.busy ? ' disabled' : '') + '>' + (ss.step === first ? 'Cancel' : 'Back') + '</button>' +
      '<button class="btn btn-primary" data-act="next"' + (ss.busy ? ' disabled' : '') + '>' +
      (last ? (ss.busy ? 'Saving…' : label) : 'Next') + '</button></div>';
  }

  function sync_fields(el) {
    var n = el.querySelector('#ss_name');
    var t = el.querySelector('#ss_total');
    if (n) ss.name = n.value;
    if (t) ss.total = t.value;
    el.querySelectorAll('.ss_rule').forEach(function (row) {
      var r = ss.rules[Number(row.dataset.i)];
      if (!r) return;
      row.querySelectorAll('[data-f]').forEach(function (inp) {
        var f = inp.dataset.f;
        r[f] = inp.type === 'checkbox' ? inp.checked : inp.value;
      });
    });
    var a = el.querySelector('#ss_attach');
    if (a) ss.attach_league = a.checked;
    var ln = el.querySelector('#ss_lname');
    var lc = el.querySelector('#ss_lcode');
    if (ln) ss.league_name = ln.value;
    if (lc) ss.league_code = lc.value;
  }

  function draw(el) {
    var wrap = el.querySelector('.season_setup');
    if (!ss) {
      wrap.innerHTML = header_html('exit') + '<div class="ss_body">' + chooser_html() + '</div>';
      return;
    }
    if (ss.done) {
      wrap.innerHTML = header_html('exit') + '<div class="ss_body">' + done_html() + '</div>';
      return;
    }
    var body = ss.step === 0 ? league_html() : ss.step === 1 ? cast_html() : ss.step === 2 ? rules_html() : review_html();
    wrap.innerHTML = header_html('prev') + '<div class="ss_body">' + steps_html() + error_html() + body + footer_html() + '</div>';
  }

  function exit_screen() {
    ss = null;
    if (typeof backToMain === 'function') backToMain();
  }

  async function handle_click(el, ev) {
    var btn = ev.target.closest('[data-act]');
    if (!btn || btn.disabled) return;
    var act = btn.dataset.act;
    var i = Number(btn.dataset.i);
    if (ss && !ss.done) sync_fields(el);

    if (act === 'exit' || act === 'finish') { exit_screen(); return; }
    if (act === 'start_new') { init_state('new'); draw(el); return; }
    if (act === 'start_edit') { init_state('edit'); draw(el); return; }
    if (!ss) return;

    if (act === 'lock_teams') {
      var sb = window.SB.client();
      var sid = ss.done.season_id;
      var r = await sb.rpc('set_teams_locked', { p_season_id: sid, p_locked: true });
      if (r.error) { ss.done.msg = err_text(r.error); }
      else { await window.SB.refreshData(); if (typeof showToast === 'function') showToast('Teams locked'); exit_screen(); return; }
      draw(el);
      return;
    }

    if (act === 'copy_code') { if (typeof copy_text === 'function') copy_text(ss.done.code, 'League code copied'); return; }
    if (act === 'open_league') {
      var done = ss.done;
      ss = null;
      if (typeof enter_league === 'function') enter_league({ leagueId: done.league_id, seasonId: done.season_id, leagueName: done.name });
      return;
    }

    if (act === 'prev') {
      ss.error = '';
      if (ss.mode === 'league' && ss.step === 0) { exit_screen(); return; }
      if (ss.step === 1 && ss.mode !== 'league') { ss = null; } else { ss.step--; }
      draw(el);
      return;
    }
    if (act === 'next') {
      ss.error = '';
      if (ss.step === 0) { ss.error = validate_league(); if (!ss.error) ss.step = 1; }
      else if (ss.step === 1) { ss.error = validate_cast(); if (!ss.error) ss.step = 2; }
      else if (ss.step === 2) { ss.error = validate_rules(); if (!ss.error) ss.step = 3; }
      else { await submit(el); return; }
      draw(el);
      return;
    }
    if (act === 'add_one') {
      var inp = el.querySelector('#ss_add');
      var n = add_queen_names(split_names(inp.value));
      ss.error = n ? '' : 'That queen is already on the list.';
      if (!inp.value.trim()) ss.error = '';
      draw(el);
      var again = el.querySelector('#ss_add');
      if (again) again.focus();
      return;
    }
    if (act === 'add_bulk') {
      var ta = el.querySelector('#ss_bulk');
      var names = split_names(ta.value);
      var added = add_queen_names(names);
      ss.error = names.length && added < names.length ? (added + ' added; duplicates skipped.') : '';
      draw(el);
      return;
    }
    if (act === 'add_template') { add_queen_names(template_queens); ss.error = ''; draw(el); return; }
    if (act === 'up' && i > 0) { var t1 = ss.queens[i - 1]; ss.queens[i - 1] = ss.queens[i]; ss.queens[i] = t1; draw(el); return; }
    if (act === 'down' && i < ss.queens.length - 1) { var t2 = ss.queens[i + 1]; ss.queens[i + 1] = ss.queens[i]; ss.queens[i] = t2; draw(el); return; }
    if (act === 'remove') {
      var q = ss.queens[i];
      if (q && !q.is_new && q.id != null) ss.removed.push(q.id);
      ss.queens.splice(i, 1);
      draw(el);
      return;
    }
    if (act === 'add_rule') {
      var used = ss.rules.map(function (r) { return String(r.code).toUpperCase(); });
      var code = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').filter(function (c) { return used.indexOf(c) < 0; })[0] || '';
      ss.rules.push({ code: code, points: 1, label: '', short_label: '', emoji: '', accumulates: false, is_seasonal: false });
      draw(el);
      return;
    }
    if (act === 'del_rule') { ss.rules.splice(i, 1); draw(el); return; }
    if (act === 'reset_rules') { ss.rules = clone_rules(template_rules); draw(el); return; }
  }

  async function submit(el) {
    var e1 = validate_cast();
    var e2 = validate_rules();
    var e0 = ss.mode === 'league' ? validate_league() : '';
    if (e0 || e1 || e2) { ss.error = e0 || e1 || e2; draw(el); return; }
    ss.busy = true;
    draw(el);
    try {
      if (ss.mode === 'league') {
        var made = await submit_league();
        ss.busy = false;
        ss.done = { mode: 'league', season_id: made.season_id, league_id: made.league_id, name: made.name, code: made.code };
        draw(el);
        return;
      }
      var id = ss.mode === 'new' ? await submit_new() : await submit_edit();
      if (window.SB && typeof window.SB.refreshData === 'function') await window.SB.refreshData();
      ss.busy = false;
      ss.done = { mode: ss.mode, season_id: id };
    } catch (e) {
      ss.busy = false;
      ss.error = err_text(e);
    }
    draw(el);
  }

  function mount(el, mode) {
    ss = null;
    el.innerHTML = '<div class="season_setup"></div>';
    var wrap = el.querySelector('.season_setup');
    wrap.addEventListener('click', function (ev) { handle_click(el, ev); });
    wrap.addEventListener('change', function (ev) {
      if (ss && ev.target.matches('[data-f="accumulates"],[data-f="is_seasonal"],#ss_attach')) sync_fields(el);
    });
    wrap.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' && ev.target.id === 'ss_add') {
        ev.preventDefault();
        var b = el.querySelector('[data-act="add_one"]');
        if (b) b.click();
      }
    });
    if (mode) init_state(mode);
    draw(el);
  }

  window.render_season_setup = function (el) {
    if (!el) return;
    if (!(typeof is_commissioner === 'function' && is_commissioner())) {
      el.innerHTML = '<div class="season_setup">' + header_html('exit') +
        '<div class="ss_body"><div class="ss_card ss_hint">Commissioner only.</div></div></div>';
      el.querySelector('[data-act="exit"]').onclick = exit_screen;
      return;
    }
    mount(el, null);
  };

  window.render_create_league = function (el) {
    if (!el) return;
    mount(el, 'league');
  };
})();
