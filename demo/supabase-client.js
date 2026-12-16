// supabase-client.js — Supabase data layer + auth for the Drag Race Fantasy PWA
// Loaded after config.js and the Supabase CDN (window.supabase is available).

window.SB = (() => {
  let _sb = null;
  let _session = null;
  let _leagueId = 1;
  let _seasonId = 1;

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
    if (!sb) return false;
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
        _leagueId
          ? sb.from('team_submissions').select('*').eq('season_id', _seasonId).eq('league_id', _leagueId)
          : sb.from('team_submissions').select('*').eq('season_id', _seasonId),
        sb.from('episodes').select('*').eq('season_id', _seasonId).order('number'),
        sb.from('scoring_rules').select('*'),
        _leagueId
          ? sb.from('league_scoring_rules').select('*').eq('league_id', _leagueId)
          : Promise.resolve({ data: [], error: null }),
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
      SEASON_CONFIG  = buildSeasonConfig(season);
      EPISODES       = buildEpisodes(episodes);
      return true;
    } catch (err) {
      console.warn('[SB] Load failed — using static data', err);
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
  async function init() {
    const sb = clientFn();
    if (!sb) return false;

    // Process any pending auth callback (magic link redirect)
    const { data: { session } } = await sb.auth.getSession();
    _session = session;

    // Listen for future auth changes
    sb.auth.onAuthStateChange(async (_event, newSession) => {
      _session = newSession;
      await applyData();
      if (typeof window.onSupabaseUpdate === 'function') window.onSupabaseUpdate();
    });

    const ok = await applyData();
    if (ok) setupRealtime(sb);
    return ok;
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

  async function signInWithEmail(email) {
    const sb = clientFn();
    if (!sb) return { error: { message: 'Supabase not configured' } };
    return sb.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: window.location.href.split('#')[0] },
    });
  }

  async function verifyOtpCode(email, token) {
    const sb = clientFn();
    if (!sb) return { error: { message: 'Supabase not configured' } };
    const { data, error } = await sb.auth.verifyOtp({ email, token: token.trim(), type: 'email' });
    if (!error && data?.session) {
      _session = data.session;
      await applyData();
    }
    return { data, error };
  }

  async function signOut() {
    const sb = clientFn();
    if (!sb) return;
    _session = null;
    return sb.auth.signOut();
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

  async function verifyLeague(joinCode, password) {
    const sb = clientFn();
    if (!sb) return { data: null, error: { message: 'Supabase not configured' } };
    const { data, error } = await sb.rpc('verify_league_password', {
      p_join_code: joinCode,
      p_password: password,
    });
    if (error) return { data: null, error };
    const row = data && data[0];
    if (!row) return { data: null, error: { message: 'Invalid response' } };
    return {
      data: {
        league_id: row.league_id,
        season_id: row.season_id,
        league_name: row.league_name,
      },
      error: null,
    };
  }

  async function getFirstLeague() {
    const sb = clientFn();
    if (!sb) return { data: null, error: { message: 'Supabase not configured' } };
    const { data, error } = await sb.from('leagues').select('id,season_id,name').order('id').limit(1);
    return { data: data && data[0] ? data[0] : null, error };
  }

  async function createLeague(name, joinCode, password, rules) {
    const sb = clientFn();
    if (!sb || !_session) return { error: { message: 'Not authenticated' } };
    const { error: profile_err } = await sb.rpc('ensure_player', { p_display_name: null });
    if (profile_err) return { error: profile_err };
    const { data: created, error: leagueErr } = await sb.rpc('create_league', {
      p_name: name,
      p_join_code: joinCode,
      p_password: password,
      p_season_id: _seasonId,
    });
    if (leagueErr) return { error: leagueErr };
    const league = { id: created[0].league_id, season_id: created[0].season_id, name: created[0].league_name };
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
      if (rulesErr) return { error: rulesErr };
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
    init, refreshData, recheckSession, getSession, getCurrentPlayer,
    signInWithEmail, verifyOtpCode, signOut, postEpisodeScores, eliminateQueen,
    setLeague, verifyLeague, getFirstLeague, createLeague, updateLeagueRules, getLeagueRules,
    client: clientFn,
  };
})();
