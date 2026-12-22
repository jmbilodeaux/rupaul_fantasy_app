(function () {
  const clone = (v) => JSON.parse(JSON.stringify(v));

  const snap = {
    rules: clone(SCORING_RULES),
    queens: clone(SHOW_QUEENS),
    players: clone(LEAGUE_PLAYERS),
    episodes: clone(EPISODES),
    cfg: clone(SEASON_CONFIG),
  };

  const past_seasons = [
    { key: 14, title: 'Season 14', year: 2022, queens: {
      'Willow Pill': 142, 'Angeria Paris VanMicheals': 131, 'Bosco': 94, 'Jasmine Kennedie': 74, 'Kerri Colby': 71,
      'Jorgeous': 66, 'Orion Story': 58, 'Daya Betty': 57, 'Maddy Morphosis': 44, 'Alyssa Hunter': 43, 'DeJa Skye': 38 } },
    { key: 13, title: 'Season 13', year: 2021, queens: {
      'Symone': 151, 'Gottmik': 118, 'Kandy Muse': 112, 'Rosé': 104, 'Olivia Lux': 72, 'Tamisha Iman': 62,
      'Denali': 61, 'Joey Jay': 53, 'Utica Queen': 51, 'LaLa Ri': 44, 'Elliott with 2 Ts': 35 } },
    { key: 12, title: 'Season 12', year: 2020, queens: {
      'Gigi Goode': 104, 'Crystal Methyd': 99, 'Jaida Essence Hall': 96, 'Heidi N Closet': 88, "Widow Von'Du": 78,
      'Jackie Cox': 62, 'Rock M. Sakura': 52, 'Aiden Zhane': 48, 'Nicky Doll': 44, 'Brita': 36, 'Jan': 30 } },
  ];

  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function pick_team(player_id, season) {
    const next = rng(player_id * 1009 + season.key * 31);
    const pool = Object.keys(season.queens);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool.slice(0, 5);
  }

  let history_cache = null;

  function build_history() {
    const by_player = {};
    snap.players.forEach(p => { by_player[p.id] = []; });
    past_seasons.forEach(season => {
      const rows = snap.players.map(p => {
        const queens = pick_team(p.id, season)
          .map(name => ({ name, pts: season.queens[name] }))
          .sort((a, b) => b.pts - a.pts);
        return { id: p.id, name: p.name, queens, points: queens.reduce((s, q) => s + q.pts, 0) };
      });
      rows.forEach(r => {
        by_player[r.id].push({
          title: season.title, year: season.year, points: r.points, queens: r.queens,
          of: rows.length,
          place: rows.filter(o => o.points > r.points).length + 1,
        });
      });
    });
    return by_player;
  }

  window.sample_history = function sample_history(player_id) {
    if (!history_cache) history_cache = build_history();
    return history_cache[player_id] || [];
  };

  function restore_globals() {
    SCORING_RULES = clone(snap.rules);
    SHOW_QUEENS = clone(snap.queens);
    LEAGUE_PLAYERS = clone(snap.players);
    EPISODES = clone(snap.episodes);
    const cfg = clone(snap.cfg);
    delete cfg.totalPot;
    Object.defineProperty(cfg, 'totalPot', {
      get() { return LEAGUE_PLAYERS.length * this.potPerPlayer; }, enumerable: true, configurable: true,
    });
    SEASON_CONFIG = cfg;
  }

  window.enter_sample = function enter_sample() {
    restore_globals();
    state.sample = true;
    state.leagueSession = { leagueId: 0, seasonId: 0, leagueName: 'Sample League', sample: true };
    state.currentTab = 'leaderboard';
    state.teamsFilter = null;
    state.expandedEp = null;
    state.league_owner = false;
    state.league_code = null;
    state.profilePlayer = null;
    if (typeof window.reset_chat === 'function') window.reset_chat();
    show_app('leaderboard');
  };

  window.update_sample_banner = function update_sample_banner() {
    const el = document.getElementById('sample-banner');
    if (el) el.classList.toggle('show', !!state.sample && state.phase === 'app');
  };
})();
