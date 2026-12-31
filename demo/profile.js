(function () {
  function ordinal(n) {
    const v = n % 100;
    const suffix = (v >= 11 && v <= 13) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th');
    return n + suffix;
  }

  function profile_player() {
    if (state.sample) return getRankedPlayers().map(p => LEAGUE_PLAYERS.find(l => l.id === p.id))[0] || null;
    const me = current_player();
    if (me) return LEAGUE_PLAYERS.find(p => p.id === me.id) || null;
    const profile = typeof window.my_player_profile === 'function' ? window.my_player_profile() : null;
    return profile ? { id: -1, name: profile.display_name, sub: '', team: [] } : null;
  }

  function current_season_row(player) {
    const queens = player.team
      .map(qid => getQueen(qid))
      .filter(Boolean)
      .map(q => ({ name: q.name, pts: queenTotal(q) }))
      .sort((a, b) => b.pts - a.pts);
    if (!queens.length) return null;
    return {
      title: SEASON_CONFIG.name || 'Current season',
      sub: `Episode ${SEASON_CONFIG.airedEpisodes} of ${SEASON_CONFIG.totalEpisodes}`,
      live: true,
      points: playerTotal(player),
      queens,
      place: getPlayerRank(player.id),
      of: LEAGUE_PLAYERS.length,
    };
  }

  let history = { key: null, rows: [], loading: false };

  window.reset_profile_history = function reset_profile_history() {
    history = { key: null, rows: [], loading: false };
  };

  function history_key() {
    const uid = window.SB?.getSession?.()?.user?.id || '';
    return uid + ':' + (state.leagueSession?.leagueId ?? '');
  }

  function load_history() {
    const key = history_key();
    if (history.key === key || history.loading) return;
    history = { key, rows: [], loading: true };
    window.SB.mySeasonHistory().then(({ data }) => {
      if (history.key !== key) return;
      history = {
        key,
        loading: false,
        rows: (data || []).map(r => ({
          title: r.season_name,
          sub: r.league_name,
          live: false,
          points: r.points,
          place: r.place,
          of: r.of_players,
          queens: r.queens || [],
          pick: r.winner_pick || null,
          pick_ok: !!r.winner_pick && r.winner_pick === r.winner_name,
          bonus: r.bonus || 0,
          winner: r.winner_name || null,
          congeniality: r.congeniality_name || null,
        })).filter(r => r.queens.length),
      };
      if (state.phase === 'app' && state.currentTab === 'profile') window.render_profile();
    });
  }

  function past_rows(player) {
    if (state.sample) {
      return typeof window.sample_history === 'function'
        ? window.sample_history(player.id).map(s => ({ ...s, sub: String(s.year), live: false })) : [];
    }
    load_history();
    return history.key === history_key() ? history.rows : [];
  }

  function badge_class(row) {
    if (row.live) return 'pf_badge pf_badge_live';
    if (row.place === 1) return 'pf_badge pf_badge_gold';
    if (row.place <= 3) return 'pf_badge pf_badge_pink';
    return 'pf_badge';
  }

  function season_card(row) {
    const top = row.queens[0];
    const width = Math.max(4, Math.round((row.of + 1 - row.place) / row.of * 100));
    const star = q => q.bought ? '<span class="pf_star">*</span>' : '';
    const queens = row.queens.map((q, i) =>
      `<span class="pf_chip${i === 0 ? ' pf_chip_top' : ''}${q.bought ? ' pf_chip_bought' : ''}">${esc_html(q.name)}${star(q)} <span class="pf_chip_pts">${q.pts}</span></span>`).join('');
    const bought = row.queens.some(q => q.bought);
    const pick_line = row.pick
      ? `<div class="pf_line"><span>Winner pick</span><strong>${esc_html(row.pick)}${row.pick_ok ? ` <span class="pf_ok">✓ +${row.bonus || 50}</span>` : ''}</strong></div>` : '';
    const notes = [
      bought ? '<div class="pf_note"><span class="pf_star">*</span> Bought queen. Points count only from the episode she was added.</div>' : '',
      row.winner ? `<div class="pf_note">Season winner: ${esc_html(row.winner)}${row.congeniality ? `. Miss Congeniality: ${esc_html(row.congeniality)}` : ''}.</div>` : '',
    ].join('');
    return `
      <section class="pf_season">
        <div class="pf_season_head">
          <div>
            <h2 class="pf_season_title">${esc_html(row.title)}</h2>
            <div class="pf_season_sub">${esc_html(row.sub)} · ${row.points} pts${row.live ? ' · in progress' : ''}</div>
          </div>
          <div class="${badge_class(row)}">${ordinal(row.place)} of ${row.of}</div>
        </div>
        <div class="pf_bar" aria-hidden="true"><div class="pf_bar_fill${row.place === 1 && !row.live ? ' pf_bar_gold' : ''}" style="width:${width}%"></div></div>
        <div class="pf_top"><span>Top queen</span><strong>${esc_html(top.name)}${star(top)} · ${top.pts} pts</strong></div>
        ${pick_line}
        <div class="pf_chips">${queens}</div>
        ${notes}
      </section>`;
  }

  function stat_tiles(done) {
    if (!done.length) return '';
    const places = done.map(r => r.place);
    const total = done.reduce((s, r) => s + r.points, 0);
    const tiles = [
      [done.length, 'Seasons played', ''],
      [places.filter(p => p === 1).length, 'Titles', 'pf_gold'],
      [places.filter(p => p <= 3).length, 'Top 3 finishes', 'pf_pink'],
      [ordinal(Math.min(...places)), 'Best finish', ''],
      [(places.reduce((a, b) => a + b, 0) / places.length).toFixed(1), 'Average finish', ''],
      [total.toLocaleString(), 'Career points', ''],
    ];
    return `<div class="pf_stats">${tiles.map(([v, l, c]) =>
      `<div class="pf_stat"><div class="pf_stat_value ${c}">${v}</div><div class="pf_stat_label">${l}</div></div>`).join('')}</div>`;
  }

  function best_queen_card(rows) {
    let best = null;
    rows.forEach(r => { if (!best || r.queens[0].pts > best.pts) best = { name: r.queens[0].name, pts: r.queens[0].pts, title: r.title, bought: !!r.queens[0].bought }; });
    if (!best) return '';
    return `
      <div class="pf_best">
        <div class="pf_label">Best queen across seasons</div>
        <div class="pf_best_row"><strong class="pf_gold">${esc_html(best.name)}${best.bought ? '*' : ''}</strong><span>${best.pts} pts · ${esc_html(best.title)}</span></div>
      </div>`;
  }

  window.render_profile = function render_profile(el) {
    el = el || document.getElementById('screen-profile');
    if (!el) return;
    const player = profile_player();
    if (!player) {
      el.innerHTML = `<div class="screen-header"><div class="header-title">👤 Profile</div></div><div class="pf_wrap"><div class="pf_empty">Your profile appears here once you have picked your team in this league.</div></div>`;
      return;
    }
    const current = season_finished() && !state.sample ? null : current_season_row(player);
    const done = past_rows(player);
    const all = current ? [current, ...done] : done;
    const initials = player.name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();
    const summary = done.length
      ? `${done.length} past season${done.length === 1 ? '' : 's'} · ${done.reduce((s, r) => s + r.points, 0).toLocaleString()} career points`
      : 'First season';
    el.innerHTML = `
      <div class="screen-header"><div class="header-title">👤 Profile</div><div class="header-sub">Season history and top queens</div></div>
      <div class="pf_wrap">
        <div class="pf_head">
          <div class="pf_avatar">${esc_html(initials)}</div>
          <div><div class="pf_name">${esc_html(player.name)}</div>${player.sub ? `<div class="name_sub">${esc_html(player.sub)}</div>` : ''}<div class="pf_sub">${summary}</div></div>
        </div>
        ${stat_tiles(done)}
        ${best_queen_card(all)}
        <div class="pf_label pf_label_pad">Season history</div>
        <div class="pf_seasons">${all.map(season_card).join('') || '<div class="pf_empty">No seasons yet.</div>'}</div>
        ${done.length ? '' : '<div class="pf_empty">Finished seasons will build up here: placements, top queens and career totals.</div>'}
      </div>`;
  };
})();
