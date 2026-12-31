// supabase-client.js — Supabase data layer + auth for the Drag Race Fantasy PWA
// Loaded after config.js and the Supabase CDN (window.supabase is available).

window.SB = (() => {
  let _sb = null;
  let _session = null;
  let _leagueId = null;
  let _seasonId = 1;
  let _realtime_on = false;
  let _auth_listening = false;

  // ── Client ───────────────────────────────────────────────────
  function clientFn() {
    if (!_sb && window.SUPABASE_CONFIG?.url && window.supabase) {
      _sb = window.supabase.createClient(
        window.SUPABASE_CONFIG.url,
        window.SUPABASE_CONFIG.anonKey,
        { auth: { flowType: 'implicit', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } }
      );
    }
    return _sb;
  }

  function setLeague(leagueId, seasonId) {
    _leagueId = leagueId;
    _seasonId = seasonId;
  }

  // ── Transform helpers ────────────────────────────────────────
  function buildScoringRules(dbRules, leagueRules) {
    const out = {};
    dbRules.forEach(r => {
      out[r.code] = {
        points: r.points,
        label: r.label,
        shortLabel: r.short_label || null,
        emoji: r.emoji,
        accumulates: r.accumulates,
        seasonal: r.is_seasonal,
        is_seasonal: r.is_seasonal,
        ruleType: 'flat',
        multiplierOf: null,
        multiplierFactor: 1,
        sort_order: r.sort_order || 0,
      };
    });
    // Apply league-specific overrides if provided
    if (leagueRules && leagueRules.length) {
      leagueRules.forEach(r => {
        out[r.code] = {
          points: r.points,
          label: r.label,
          shortLabel: r.short_label || null,
          emoji: r.emoji,
          accumulates: r.accumulates,
          seasonal: r.is_seasonal,
          is_seasonal: r.is_seasonal,
          ruleType: r.rule_type || 'flat',
          multiplierOf: r.multiplier_of || null,
          multiplierFactor: r.multiplier_factor || 1,
          sort_order: r.sort_order || 0,
        };
      });
    }
    return out;
  }

  function buildShowQueens(dbQueens, eqScores, rulesMap) {
    return dbQueens.map(q => {
      const episodeCodes  = {};
      const episodePoints = {};
      eqScores.filter(s => s.queen_id === q.id).forEach(s => {
        episodeCodes[s.episode]  = s.codes.join(',');
        episodePoints[s.episode] = s.codes.reduce((sum, c) => sum + (rulesMap[c]?.points || 0), 0);
      });
      return {
        id: q.id, name: q.name, color: q.ui_color,
        eliminated: q.eliminated, eliminatedEp: q.eliminated_ep,
        episodeCodes, episodePoints,
      };
    });
  }

  function buildLeaguePlayers(dbPlayers, teamSubs) {
    const subMap = {};
    teamSubs.forEach(ts => { subMap[ts.player_id] = ts; });
    return dbPlayers
      .filter(p => subMap[p.id])
      .sort((a, b) => a.display_name.localeCompare(b.display_name))
      .map((p, i) => ({
        id: i + 1,
        _uuid: p.id,
        _authId: p.auth_id,   // the Supabase Auth user ID — used to match the session
        name: p.display_name,
        sub: p.drag_name && p.real_label ? p.real_label : '',
        isAdmin: p.is_admin,
        team: subMap[p.id].queen_ids,
        pickedWinner: subMap[p.id].winner_pick,
      }));
  }

  function buildSeasonConfig(s) {
    return {
      name: s.name, shortName: s.short_name || 'RPDR',
      totalEpisodes: s.total_episodes, airedEpisodes: s.aired_episodes,
      teamsLocked: s.teams_locked, potPerPlayer: s.pot_per_player,
      potSplit: s.pot_split, seasonWinner: s.season_winner, missCongen: s.miss_congen,
      get totalPot() { return LEAGUE_PLAYERS.length * this.potPerPlayer; },
    };
  }

  function buildEpisodes(dbEps) {
    return dbEps.map(e => ({ number: e.number, title: e.title || `Episode ${e.number}`,
                              aired: e.aired, summary: e.summary }));
  }

  // ── Apply data to globals ────────────────────────────────────
  async function applyData() {
    const sb = clientFn();
    if (!sb || !_leagueId) return false;
    try {
      const [
        { data: season,      error: e1 },
        { data: queens,      error: e2 },
        { data: eqScores,    error: e3 },
        { data: players,     error: e4 },
        { data: teamSubs,    error: e5 },
        { data: episodes,    error: e6 },
        { data: rules,       error: e7 },
        { data: leagueRules, error: e8 },
      ] = await Promise.all([
        sb.from('seasons').select('*').eq('id', _seasonId).single(),
        sb.from('show_queens').select('*').eq('season_id', _seasonId).order('sort_order'),
        sb.from('episode_queen_scores').select('*').eq('season_id', _seasonId),
        sb.from('players').select('*'),
        sb.from('team_submissions').select('*').eq('season_id', _seasonId).eq('league_id', _leagueId),
        sb.from('episodes').select('*').eq('season_id', _seasonId).order('number'),
        sb.from('scoring_rules').select('*'),
        sb.from('league_scoring_rules').select('*').eq('league_id', _leagueId),
      ]);
      if (e1 || e2 || e3 || e4 || e5 || e6 || e7) {
        console.warn('[SB] Load errors:', { e1, e2, e3, e4, e5, e6, e7, e8 });
        return false;
      }
      const rulesMap = buildScoringRules(rules, leagueRules || []);
      // Override the global vars (data.js uses var, not const)
      SCORING_RULES  = rulesMap;
      SHOW_QUEENS    = buildShowQueens(queens, eqScores, rulesMap);
      LEAGUE_PLAYERS = buildLeaguePlayers(players, teamSubs);
      try {
        const { data: finals, error: fe } = await sb.from('season_results').select('player_id,points').eq('league_id', _leagueId);
        if (!fe && finals && finals.length) {
          const by_id = {};
          finals.forEach(r => { by_id[r.player_id] = r.points; });
          LEAGUE_PLAYERS.forEach(lp => { if (by_id[lp._uuid] !== undefined) lp.finalTotal = by_id[lp._uuid]; });
        }
      } catch (e) { /* season_results is optional */ }
      SEASON_CONFIG  = buildSeasonConfig(season);
      EPISODES       = buildEpisodes(episodes);
      if (!_realtime_on) { _realtime_on = true; setupRealtime(sb); }
      return true;
    } catch (err) {
      console.warn('[SB] load failed', err);
      return false;
    }
  }

  // ── Realtime ─────────────────────────────────────────────────
  function setupRealtime(sb) {
    sb.channel('scores')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'player_episode_scores' },
        async () => {
          await applyData();
          if (typeof window.onSupabaseUpdate === 'function') window.onSupabaseUpdate();
        })
      .subscribe();
  }

  // ── Public API ───────────────────────────────────────────────
  function stored_session_key() {
    try {
      return Object.keys(localStorage).find(k => /^sb-.+-auth-token$/.test(k) && localStorage.getItem(k)) || null;
    } catch (e) {
      return null;
    }
  }

  function wait_ms(ms) {
    return new Promise(r => setTimeout(r, ms));
  }

  async function init() {
    const sb = clientFn();
    if (!sb) return false;
    if (!_auth_listening) {
      _auth_listening = true;
      sb.auth.onAuthStateChange((event, newSession) => {
        if (event === 'INITIAL_SESSION' && !newSession && _session) return;
        _session = newSession;
        if (event === 'SIGNED_OUT' && typeof window.on_auth_signed_out === 'function') {
          setTimeout(() => window.on_auth_signed_out(), 0);
        }
      });
    }
    const stored_key = stored_session_key();
    let session = null;
    let last_error = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await sb.auth.getSession();
      session = res.data?.session || null;
      last_error = res.error || null;
      if (session || !stored_key || !last_error) break;
      await wait_ms(700 * (attempt + 1));
    }
    console.info('[auth] boot: stored session ' + (stored_key ? 'found' : 'none')
      + ', restored ' + (session ? 'yes' : 'no') + ', origin ' + location.origin);
    if (!session && stored_key && last_error) throw last_error;
    _session = session;
    return true;
  }

  async function refreshSession() {
    const sb = clientFn();
    if (!sb) return null;
    const { data, error } = await sb.auth.refreshSession();
    if (!error && data?.session) _session = data.session;
    return error ? null : data.session;
  }

  async function refreshData() {
    return applyData();
  }

  // Re-checks localStorage for a session (call after returning from magic link in Safari)
  async function recheckSession() {
    const sb = clientFn();
    if (!sb) return null;
    const { data: { session } } = await sb.auth.getSession();
    _session = session;
    if (session) await applyData();
    return session;
  }

  function getSession() { return _session; }

  function getCurrentPlayer() {
    if (!_session) return null;
    return LEAGUE_PLAYERS.find(p => p._authId === _session.user.id) || null;
  }

  async function signInWithEmail(email, name, create_user) {
    const sb = clientFn();
    if (!sb) return { error: { message: 'Supabase not configured' } };
    const options = {
      emailRedirectTo: window.location.href.split('#')[0],
      shouldCreateUser: create_user !== false,
    };
    if (name) options.data = { display_name: `${name.first} ${name.last.charAt(0).toUpperCase()}.`.slice(0, 40), first_name: name.first, last_name: name.last };
    return sb.auth.signInWithOtp({ email, options });
  }

  async function ensureMyPlayer() {
    const sb = clientFn();
    if (!sb) return null;
    try {
      const { data, error } = await sb.rpc('ensure_my_player');
      return error ? null : data;
    } catch (e) {
      return null;
    }
  }

  async function verifyOtpCode(email, token) {
    const sb = clientFn();
    if (!sb) return { error: { message: 'Supabase not configured' } };
    const { data, error } = await sb.auth.verifyOtp({ email, token: token.trim(), type: 'email' });
    if (!error && data?.session) _session = data.session;
    return { data, error };
  }

  async function changeEmail(new_email) {
    const sb = clientFn();
    if (!sb) return { error: { message: 'Supabase not configured' } };
    return sb.auth.updateUser({ email: new_email }, { emailRedirectTo: window.location.href.split('#')[0] });
  }

  async function verifyEmailChange(new_email, token) {
    const sb = clientFn();
    if (!sb) return { error: { message: 'Supabase not configured' } };
    const { data, error } = await sb.auth.verifyOtp({ email: new_email, token: token.trim(), type: 'email_change' });
    if (!error && data?.session) _session = data.session;
    return { data, error };
  }

  async function mySeasonHistory() {
    const sb = clientFn();
    if (!sb || !_session) return { data: [], error: null };
    try {
      const { data, error } = await sb.rpc('my_season_history');
      return { data: error ? [] : (data || []), error };
    } catch (e) {
      return { data: [], error: e };
    }
  }

  async function pastPlayerChoices(leagueId) {
    const sb = clientFn();
    if (!sb || !_session) return { data: [], error: null };
    const { data, error } = await sb.rpc('past_player_choices', { p_league_id: leagueId });
    return { data: error ? [] : (data || []), error };
  }

  async function claimPastPlayer(leagueId, playerId) {
    const sb = clientFn();
    if (!sb || !_session) return { error: { message: 'Not authenticated' } };
    return sb.rpc('claim_past_player', { p_league_id: leagueId, p_player_id: playerId });
  }

  async function unlinkPastPlayer(playerId) {
    const sb = clientFn();
    if (!sb || !_session) return { error: { message: 'Not authenticated' } };
    return sb.rpc('unlink_past_player', { p_player_id: playerId });
  }

  async function signOut() {
    const sb = clientFn();
    _session = null;
    _leagueId = null;
    if (!sb) return;
    try { await sb.auth.signOut(); } catch (e) { console.warn('[SB] sign out failed', e); }
  }

  async function postEpisodeScores(episode, queensCodes) {
    if (!_session) return { error: 'Not authenticated' };
    const res = await fetch(
      `${window.SUPABASE_CONFIG.url}/functions/v1/post-episode-scores`,
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${_session.access_token}`,
          'Content-Type': 'application/json',
          'apikey': window.SUPABASE_CONFIG.anonKey,
        },
        body: JSON.stringify({ season_id: _seasonId, episode, queen_scores: queensCodes }),
      }
    );
    return res.json();
  }

  async function eliminateQueen(queenId, eliminatedEp) {
    const sb = clientFn();
    if (!sb || !_session) return;
    return sb.from('show_queens')
      .update({ eliminated: true, eliminated_ep: eliminatedEp })
      .eq('id', queenId);
  }

  function first_row(data) {
    return Array.isArray(data) ? data[0] || null : data || null;
  }

  async function myLeagues() {
    const sb = clientFn();
    if (!sb) return { data: null, error: { message: 'Supabase not configured' } };
    const { data, error } = await sb.rpc('my_leagues');
    if (error) return { data: null, error };
    const rows = (data || []).map(r => ({ league_id: r.league_id, season_id: r.season_id, league_name: r.league_name }));
    return { data: rows, error: null };
  }

  async function joinLeagueByCode(joinCode) {
    const sb = clientFn();
    if (!sb) return { data: null, error: { message: 'Supabase not configured' } };
    const { data, error } = await sb.rpc('join_league', { p_join_code: joinCode });
    if (error) return { data: null, error };
    const row = first_row(data);
    if (!row) return { data: null, error: { message: 'invalid_code' } };
    return { data: { league_id: row.league_id, season_id: row.season_id, league_name: row.league_name }, error: null };
  }

  async function leagueJoinCode(leagueId) {
    const sb = clientFn();
    if (!sb) return { data: null, error: { message: 'Supabase not configured' } };
    const { data, error } = await sb.rpc('league_join_code', { p_league_id: leagueId });
    if (error) return { data: null, error };
    return { data: typeof data === 'string' ? data : first_row(data)?.league_join_code || null, error: null };
  }

  async function createLeague(name, joinCode, rules) {
    const sb = clientFn();
    if (!sb || !_session) return { error: { message: 'Not authenticated' } };
    const { error: profile_err } = await sb.rpc('ensure_player', { p_display_name: null });
    if (profile_err) return { error: profile_err };
    const { data: created, error: leagueErr } = await sb.rpc('create_league', {
      p_name: name,
      p_join_code: joinCode,
      p_season_id: _seasonId,
    });
    if (leagueErr) return { error: leagueErr };
    const row = first_row(created);
    if (!row) return { error: { message: 'League was not created' } };
    const league = { id: row.league_id, season_id: row.season_id, name: row.league_name, join_code: row.join_code || joinCode };
    // Insert custom rules if provided
    if (rules && rules.length) {
      const ruleRows = rules.map(r => ({
        league_id: league.id,
        code: r.code,
        points: r.points,
        label: r.label,
        short_label: r.shortLabel || null,
        emoji: r.emoji || null,
        accumulates: !!r.accumulates,
        is_seasonal: !!r.is_seasonal,
        rule_type: r.rule_type || 'flat',
        multiplier_of: r.multiplier_of || null,
        multiplier_factor: r.multiplier_factor || 1,
        sort_order: r.sort_order || 0,
      }));
      const { error: rulesErr } = await sb.from('league_scoring_rules').insert(ruleRows);
      if (rulesErr) return { data: league, error: null, rules_error: rulesErr };
    }
    return { data: league, error: null };
  }

  async function updateLeagueRules(leagueId, rules) {
    const sb = clientFn();
    if (!sb || !_session) return { error: { message: 'Not authenticated' } };
    // Delete existing rules and replace
    const { error: delErr } = await sb.from('league_scoring_rules')
      .delete().eq('league_id', leagueId);
    if (delErr) return { error: delErr };
    if (rules && rules.length) {
      const ruleRows = rules.map(r => ({
        league_id: leagueId,
        code: r.code,
        points: r.points,
        label: r.label,
        short_label: r.shortLabel || null,
        emoji: r.emoji || null,
        accumulates: !!r.accumulates,
        is_seasonal: !!r.is_seasonal,
        rule_type: r.rule_type || 'flat',
        multiplier_of: r.multiplier_of || null,
        multiplier_factor: r.multiplier_factor || 1,
        sort_order: r.sort_order || 0,
      }));
      const { error: insErr } = await sb.from('league_scoring_rules').insert(ruleRows);
      if (insErr) return { error: insErr };
    }
    return { error: null };
  }

  async function getLeagueRules(leagueId) {
    const sb = clientFn();
    if (!sb) return { data: null, error: { message: 'Supabase not configured' } };
    return sb.from('league_scoring_rules').select('*').eq('league_id', leagueId).order('sort_order');
  }

  return {
    init, refreshData, refreshSession, recheckSession, getSession, getCurrentPlayer,
    signInWithEmail, verifyOtpCode, signOut, postEpisodeScores, eliminateQueen,
    setLeague, ensureMyPlayer, mySeasonHistory, pastPlayerChoices, claimPastPlayer, unlinkPastPlayer, changeEmail, verifyEmailChange, myLeagues, joinLeagueByCode, leagueJoinCode, createLeague, updateLeagueRules, getLeagueRules,
    client: clientFn,
  };
})();
