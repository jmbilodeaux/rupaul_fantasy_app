(function () {
  var sim_count = 1200;
  var selected_id = null;
  var cache = { key: null, value: null };
  var proj = { text: null, data: null, loaded: false };
  var model_cache = { key: null, value: null };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function fmt(n, d) {
    if (n == null || !isFinite(n)) return '-';
    var v = Math.round(n * Math.pow(10, d || 0)) / Math.pow(10, d || 0);
    return String(v);
  }

  function ordinal(n) {
    return ['', '1st', '2nd', '3rd'][n] || n + 'th';
  }

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hash_str(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function get_queens() {
    if (typeof state !== 'undefined' && state && state.queens && state.queens.length) return state.queens;
    return typeof SHOW_QUEENS !== 'undefined' ? SHOW_QUEENS : [];
  }

  function queen_pts(q) {
    var s = 0;
    var ep = q.episodePoints || {};
    for (var k in ep) s += ep[k] || 0;
    return s;
  }

  function player_pts(p, qmap) {
    if (typeof playerTotal === 'function') {
      try { return playerTotal(p); } catch (e) { /* fall through */ }
    }
    return (p.team || []).reduce(function (s, id) { return s + (qmap[id] ? queen_pts(qmap[id]) : 0); }, 0);
  }

  function percentile(arr, p) {
    if (!arr.length) return 0;
    var a = arr.slice().sort(function (x, y) { return x - y; });
    var i = Math.min(a.length - 1, Math.max(0, Math.ceil(p * a.length) - 1));
    return a[i];
  }

  function mean(arr) {
    return arr.length ? arr.reduce(function (s, v) { return s + v; }, 0) / arr.length : 0;
  }

  function build_model() {
    var queens = get_queens();
    var players = typeof LEAGUE_PLAYERS !== 'undefined' ? LEAGUE_PLAYERS : [];
    var cfg = typeof SEASON_CONFIG !== 'undefined' ? SEASON_CONFIG : {};
    var rules = typeof SCORING_RULES !== 'undefined' ? SCORING_RULES : {};
    var eps = typeof EPISODES !== 'undefined' ? EPISODES : [];

    var total_eps = cfg.totalEpisodes || eps.length || 0;
    var aired = cfg.airedEpisodes;
    if (aired == null) aired = eps.filter(function (e) { return e.aired; }).length;
    aired = Math.min(aired, total_eps || aired);
    var remaining = Math.max(0, total_eps - aired);
    var finished = remaining === 0 && total_eps > 0 && aired > 0;

    var qmap = {};
    queens.forEach(function (q) { qmap[q.id] = q; });

    var field_pool = [];
    var qinfo = {};
    queens.forEach(function (q) {
      var hist = [];
      for (var e = 1; e <= aired; e++) {
        if (q.eliminated && q.eliminatedEp != null && e > q.eliminatedEp) continue;
        var v = (q.episodePoints || {})[e];
        hist.push(v == null ? 0 : v);
      }
      qinfo[q.id] = {
        q: q, total: queen_pts(q), hist: hist,
        avg: hist.length ? mean(hist) : 0,
        alive: !q.eliminated
      };
      if (!q.eliminated) field_pool = field_pool.concat(hist);
    });
    if (!field_pool.length) field_pool = [3];
    var field_avg = mean(field_pool);
    var field_max = Math.max.apply(null, field_pool);

    queens.forEach(function (q) {
      var qi = qinfo[q.id];
      qi.ceiling = qi.hist.length >= 3 ? Math.min(field_max, Math.max(percentile(qi.hist, 0.9), qi.avg)) : Math.min(field_max, percentile(field_pool, 0.9));
      qi.ability = qi.hist.length ? (qi.hist.length * qi.avg + 3 * field_avg) / (qi.hist.length + 3) : field_avg;
    });

    var rows = players.map(function (p) {
      var team = (p.team || []).filter(function (id) { return qmap[id]; });
      return { p: p, id: p.id, name: p.name, team: team, total: player_pts(p, qmap) };
    });
    var has_teams = rows.some(function (r) { return r.team.length > 0; });
    rows.sort(function (a, b) { return b.total - a.total || String(a.name).localeCompare(String(b.name)); });
    rows.forEach(function (r) {
      r.rank = rows.filter(function (o) { return o.total > r.total; }).length + 1;
      r.pace = aired > 0 ? r.total / aired : 0;
    });

    var split = cfg.potSplit || { first: 0.6, second: 0.25, third: 0.15 };
    var total_pot = 0;
    try { total_pot = cfg.totalPot || 0; } catch (e) { total_pot = 0; }
    var pot = [0, (split.first || 0) * total_pot, (split.second || 0) * total_pot, (split.third || 0) * total_pot];

    var bonus = {
      h: rules.H ? rules.H.points : 50,
      i: rules.I ? rules.I.points : 30,
      j: rules.J ? rules.J.points : 25,
      k: rules.K ? rules.K.points : 20
    };

    return {
      queens: queens, qmap: qmap, qinfo: qinfo, rows: rows, has_teams: has_teams,
      aired: aired, total_eps: total_eps, remaining: remaining, finished: finished,
      field_pool: field_pool, field_avg: field_avg, pot: pot, bonus: bonus,
      season_winner: cfg.seasonWinner || null, miss_congen: cfg.missCongen || null
    };
  }

  function rel_time(iso) {
    var t = Date.parse(iso);
    if (!isFinite(t)) return 'unknown';
    var s = Math.max(0, Math.round((Date.now() - t) / 1000));
    if (s < 60) return 'just now';
    var mi = Math.round(s / 60);
    if (mi < 60) return mi + ' min ago';
    var h = Math.round(mi / 60);
    if (h < 48) return h + ' h ago';
    return Math.round(h / 24) + ' d ago';
  }

  function valid_proj(d) {
    return !!(d && typeof d === 'object' && d.meta && typeof d.meta === 'object' && Array.isArray(d.leagues));
  }

  function load_proj() {
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, 4000) : null;
    return fetch('projections.json', { cache: 'no-store', signal: ctl ? ctl.signal : undefined })
      .then(function (res) { return res.ok ? res.text() : null; })
      .catch(function () { return null; })
      .then(function (text) {
        if (timer) clearTimeout(timer);
        var data = null;
        if (text) {
          try { data = JSON.parse(text); } catch (e) { data = null; }
          if (!valid_proj(data)) { data = null; text = null; }
        }
        var changed = text !== proj.text;
        proj = { text: text, data: data, loaded: true };
        return changed;
      });
  }

  function proj_for_league(m) {
    var d = proj.data;
    if (!d) return null;
    var ls = typeof state !== 'undefined' && state ? state.leagueSession : null;
    var sid = ls && ls.seasonId != null ? Number(ls.seasonId) : null;
    if (sid != null && d.meta.season_id != null && Number(d.meta.season_id) !== sid) return null;
    var lid = ls && ls.leagueId != null ? Number(ls.leagueId) : null;
    var lg = null;
    d.leagues.forEach(function (l) { if (lid != null && Number(l.league_id) === lid) lg = l; });
    if (!lg && lid == null && d.leagues.length === 1) lg = d.leagues[0];
    if (!lg || !Array.isArray(lg.players)) return null;
    return { meta: d.meta, league: lg, queens: Array.isArray(d.queens) ? d.queens : [] };
  }

  function match_player(row, players) {
    var uuid = row.p && row.p._uuid != null ? String(row.p._uuid) : null;
    var hit = null;
    if (uuid) players.forEach(function (pl) { if (!hit && String(pl.player_id) === uuid) hit = pl; });
    if (!hit) {
      var nm = String(row.name == null ? '' : row.name).trim().toLowerCase();
      var named = players.filter(function (pl) { return String(pl.name == null ? '' : pl.name).trim().toLowerCase() === nm; });
      if (named.length === 1) hit = named[0];
    }
    if (hit && (!Array.isArray(hit.final_samples) || !hit.final_samples.length)) return null;
    return hit;
  }

  function model_sim(m, pj) {
    var key = [proj.text ? proj.text.length : 0, pj.meta.generated_at, pj.meta.input_stamp, m.rows.map(function (r) { return r.id + ':' + r.total + ':' + (r.p._uuid || ''); }).join('|')].join('#');
    if (model_cache.key === key) return model_cache.value;
    var n = m.rows.length;
    var matched = m.rows.map(function (r) { return match_player(r, pj.league.players); });
    var n_matched = matched.filter(function (x) { return x; }).length;
    if (!n_matched) { model_cache = { key: key, value: null }; return null; }
    var sims = Infinity;
    matched.forEach(function (pl) { if (pl) sims = Math.min(sims, pl.final_samples.length); });
    var heur = null;
    if (n_matched < n) heur = run_sim(m);
    var fin = m.rows.map(function (r, i) {
      var arr = new Float32Array(sims);
      var pl = matched[i];
      for (var s = 0; s < sims; s++) {
        var v;
        if (pl) v = Number(pl.final_samples[s]);
        else v = heur && heur.fin[i] && heur.fin[i].length ? heur.fin[i][s % heur.fin[i].length] : r.total;
        arr[s] = isFinite(v) ? v : r.total;
      }
      return arr;
    });
    var res = m.rows.map(function () { return [0, 0, 0, 0]; });
    for (var s2 = 0; s2 < sims; s2++) {
      for (var i = 0; i < n; i++) {
        var place = 1;
        for (var o = 0; o < n; o++) if (fin[o][s2] > fin[i][s2]) place++;
        if (place <= 3) res[i][place]++;
      }
    }
    var out = res.map(function (c) {
      var p1 = c[1] / sims, p2 = c[2] / sims, p3 = c[3] / sims;
      return [0, p1, p2, p3, p1 + p2 + p3];
    });
    var mean_final = fin.map(function (a, i) {
      var pl = matched[i];
      if (pl && isFinite(pl.exp_final)) return Number(pl.exp_final);
      var t = 0;
      for (var s3 = 0; s3 < sims; s3++) t += a[s3];
      return t / sims;
    });
    var qexp = {};
    pj.queens.forEach(function (q) { if (q && q.queen_id != null && isFinite(q.exp_remaining_points)) qexp[q.queen_id] = Number(q.exp_remaining_points); });
    var value = { res: out, sims: sims, fin: fin, mean_final: mean_final, qexp: qexp, matched: n_matched, total: n, meta: pj.meta };
    model_cache = { key: key, value: value };
    return value;
  }

  function render_source(sim) {
    if (!sim || !sim.meta) return '<div class="ol-src">Quick estimate · in-app simulation</div>';
    var t = 'Statistical model · updated ' + esc(rel_time(sim.meta.generated_at)) + ' · ' + sim.sims + ' simulations';
    if (sim.matched < sim.total) t += ' · ' + (sim.total - sim.matched) + ' player(s) on quick estimate';
    return '<div class="ol-src ol-src-model">' + t + '</div>';
  }

  function render_behind(m, sim) {
    if (!sim || !sim.meta || sim.meta.aired_episodes == null) return '';
    var mod = Number(sim.meta.aired_episodes);
    if (!isFinite(mod) || mod === m.aired) return '';
    return '<div class="ol-behind">Projection is ' + (mod < m.aired ? 'behind' : 'ahead') + ': model has ' + mod + ' episodes aired, the app has ' + m.aired + '</div>';
  }

  function max_possible(m, r) {
    var cur = r.total;
    if (m.remaining === 0) return cur;
    var add = 0;
    var alive_team = r.team.filter(function (id) { return m.qinfo[id].alive; });
    alive_team.forEach(function (id) { add += m.remaining * m.qinfo[id].ceiling; });
    if (alive_team.length) {
      add += m.bonus.i;
      if (r.p.pickedWinner != null && m.qinfo[r.p.pickedWinner] && m.qinfo[r.p.pickedWinner].alive) add += m.bonus.h;
    }
    if (r.team.length) add += m.bonus.j;
    add += m.bonus.k * Math.min(alive_team.length, 4);
    return cur + add;
  }

  function run_sim(m) {
    var n = m.rows.length;
    var res = m.rows.map(function () { return [0, 0, 0, 0]; });
    if (!n || !m.has_teams) return { res: res, sims: 0, fin: [], mean_final: m.rows.map(function (r) { return r.total; }) };
    var key = [m.aired, m.total_eps, m.rows.map(function (r) { return r.id + ':' + r.total + ':' + r.team.join('.') + ':' + r.p.pickedWinner; }).join('|'),
      m.queens.map(function (q) { return q.id + (q.eliminated ? 'x' : 'o'); }).join('')].join('#');
    if (cache.key === key) return cache.value;

    var rand = mulberry32(hash_str(key));
    var sims = Math.max(200, Math.min(sim_count, Math.floor(60000 / Math.max(1, n * 2 + m.queens.length * Math.max(1, m.remaining)))));
    var alive_ids = m.queens.filter(function (q) { return !q.eliminated; }).map(function (q) { return q.id; });
    var all_ids = m.queens.map(function (q) { return q.id; });
    var sum_final = m.rows.map(function () { return 0; });
    var fin = m.rows.map(function () { return new Float32Array(sims); });
    var idx_of = {};
    m.rows.forEach(function (r, i) { idx_of[r.id] = i; });

    function draw(qi) {
      var h = qi.hist;
      if (h.length >= 3 && rand() < 0.7) return h[Math.floor(rand() * h.length)];
      return m.field_pool[Math.floor(rand() * m.field_pool.length)];
    }

    for (var s = 0; s < sims; s++) {
      var gain = {};
      alive_ids.forEach(function (id) { gain[id] = 0; });
      var alive = alive_ids.slice();
      var finalists_bonus = {};
      for (var e = 1; e <= m.remaining; e++) {
        for (var a = 0; a < alive.length; a++) gain[alive[a]] += draw(m.qinfo[alive[a]]);
        if (e < m.remaining && alive.length > 3) {
          var wsum = 0;
          var ws = alive.map(function (id) { var w = 1 / (0.5 + Math.max(0.1, m.qinfo[id].ability)); wsum += w; return w; });
          var pick = rand() * wsum;
          var j = 0;
          while (j < alive.length - 1 && pick > ws[j]) { pick -= ws[j]; j++; }
          alive.splice(j, 1);
        }
      }
      var winner = m.season_winner;
      if (m.remaining > 0) {
        alive.forEach(function (id) { finalists_bonus[id] = true; });
        if (!winner && alive.length) {
          var tw = 0;
          var wl = alive.map(function (id) { var w = Math.pow(Math.max(0.2, m.qinfo[id].ability), 2); tw += w; return w; });
          var pk = rand() * tw;
          var k = 0;
          while (k < alive.length - 1 && pk > wl[k]) { pk -= wl[k]; k++; }
          winner = alive[k];
        }
      }
      var mc = m.miss_congen || (all_ids.length ? all_ids[Math.floor(rand() * all_ids.length)] : null);
      var finals = m.rows.map(function (r) {
        var t = r.total;
        r.team.forEach(function (id) {
          if (gain[id] != null) t += gain[id];
          if (m.remaining > 0) {
            if (finalists_bonus[id]) t += m.bonus.k;
            if (winner === id) t += m.bonus.i;
          }
        });
        if (m.remaining > 0) {
          if (r.team.indexOf(mc) >= 0) t += m.bonus.j;
          if (winner != null && r.p.pickedWinner === winner) t += m.bonus.h;
        }
        return t;
      });
      for (var i = 0; i < n; i++) {
        var place = 1;
        for (var o = 0; o < n; o++) if (finals[o] > finals[i]) place++;
        if (place <= 3) res[i][place]++;
        sum_final[i] += finals[i];
        fin[i][s] = finals[i];
      }
    }

    var out = res.map(function (c) {
      var p1 = c[1] / sims, p2 = c[2] / sims, p3 = c[3] / sims;
      return [0, p1, p2, p3, p1 + p2 + p3];
    });
    var value = { res: out, sims: sims, fin: fin, mean_final: sum_final.map(function (v) { return v / sims; }) };
    cache = { key: key, value: value };
    return value;
  }

  function place_status(need_pp, pace, ceil_pp, out, gap) {
    if (out) return { k: 'out', t: 'Out' };
    if (gap <= 0) return { k: 'on', t: 'On track' };
    if (need_pp <= pace * 1.15) return { k: 'on', t: 'On track' };
    if (need_pp <= pace * 1.6) return { k: 'reach', t: 'In reach' };
    if (need_pp <= ceil_pp) return { k: 'long', t: 'Long shot' };
    return { k: 'out', t: 'Out' };
  }

  function analyse(m, sim, r, ri) {
    var rem = m.remaining;
    var others = m.rows.filter(function (o) { return o.id !== r.id; });
    var field_pace = m.aired > 0 ? mean(m.rows.map(function (x) { return x.pace; })) : m.field_avg * 5;
    var mp = max_possible(m, r);
    var alive_team = r.team.filter(function (id) { return m.qinfo[id].alive; });
    var ceil_pp = alive_team.reduce(function (s, id) { return s + m.qinfo[id].ceiling; }, 0);
    var places = [];
    for (var p = 1; p <= 3; p++) {
      var holder = others[p - 1];
      if (!holder) { places.push(null); continue; }
      var target = holder.total + rem * field_pace;
      var gap = target - r.total;
      var need_pp = rem > 0 ? gap / rem : (gap > 0 ? Infinity : 0);
      var out = mp < holder.total || (rem === 0 && gap > 0 && r.total < holder.total);
      var st = m.finished ? (r.total >= holder.total ? { k: 'on', t: 'Secured' } : { k: 'out', t: 'Out' }) : place_status(need_pp, r.pace, ceil_pp, out, gap);
      places.push({ place: p, holder: holder, target: target, gap: gap, need_pp: need_pp, out: out, st: st, held_now: r.total > holder.total || (r.total === holder.total && r.rank <= p) });
    }
    return { mp: mp, places: places, field_pace: field_pace, alive_team: alive_team, ceil_pp: ceil_pp };
  }

  function pct(v) { return Math.round(v * 100) + '%'; }

  function trunc(s, n) {
    s = String(s == null ? '' : s);
    return s.length > n ? s.slice(0, n - 1) + '…' : s;
  }

  function render_header(m, r, sel_html) {
    var tied = m.rows.filter(function (o) { return o.total === r.total && o.id !== r.id; }).length;
    return '<div class="ol-head">' +
      '<div class="ol-head-top"><div class="ol-title">Outlook</div>' + sel_html + '</div>' +
      '<div class="ol-stats">' +
        '<div class="ol-stat"><div class="ol-stat-v">' + fmt(r.total) + '</div><div class="ol-stat-l">Points</div></div>' +
        '<div class="ol-stat"><div class="ol-stat-v">' + (tied ? 'T' : '') + r.rank + '<small> / ' + m.rows.length + '</small></div><div class="ol-stat-l">Rank</div></div>' +
        '<div class="ol-stat"><div class="ol-stat-v">' + m.aired + '<small> / ' + m.total_eps + '</small></div><div class="ol-stat-l">Aired</div></div>' +
        '<div class="ol-stat"><div class="ol-stat-v">' + m.remaining + '</div><div class="ol-stat-l">Left</div></div>' +
      '</div></div>';
  }

  function head_to_head(sim, a, b) {
    var fa = sim.fin[a], fb = sim.fin[b], w = 0;
    for (var s = 0; s < sim.sims; s++) {
      if (fa[s] > fb[s]) w += 1;
      else if (fa[s] === fb[s]) w += 0.5;
    }
    return w / sim.sims;
  }

  function build_bracket(m, sim) {
    var n = m.rows.length;
    var size = n >= 5 ? 8 : n >= 3 ? 4 : n === 2 ? 2 : 1;
    if (size < 2) return null;
    var order = m.rows.map(function (x, i) { return i; }).sort(function (a, b) {
      return sim.mean_final[b] - sim.mean_final[a] || m.rows[b].total - m.rows[a].total || a - b;
    });
    var seed_of = {};
    order.forEach(function (idx, i) { seed_of[idx] = i + 1; });
    function at_seed(s) { return s <= n ? order[s - 1] : null; }

    function play(a, b) {
      if (a == null && b == null) return { a: null, b: null, pa: null, w: null, l: null };
      if (a == null) return { a: a, b: b, pa: null, w: b, l: null };
      if (b == null) return { a: a, b: b, pa: null, w: a, l: null };
      var pa = head_to_head(sim, a, b);
      var w = pa > 0.5 ? a : pa < 0.5 ? b : (seed_of[a] < seed_of[b] ? a : b);
      return { a: a, b: b, pa: pa, w: w, l: w === a ? b : a };
    }

    var pairs = { 8: [[1, 8], [4, 5], [2, 7], [3, 6]], 4: [[1, 4], [2, 3]], 2: [[1, 2]] }[size];
    var rounds = [pairs.map(function (p) { return play(at_seed(p[0]), at_seed(p[1])); })];
    while (rounds[rounds.length - 1].length > 1) {
      var prev = rounds[rounds.length - 1];
      var nxt = [];
      for (var i = 0; i < prev.length; i += 2) nxt.push(play(prev[i].w, prev[i + 1].w));
      rounds.push(nxt);
    }
    var final = rounds[rounds.length - 1][0];
    var third = rounds.length >= 2 ? play(rounds[rounds.length - 2][0].l, rounds[rounds.length - 2][1].l) : null;
    var podium = [final.w, final.l, third ? third.w : null];
    var in_bracket = {};
    rounds[0].forEach(function (mt) {
      if (mt.a != null) in_bracket[mt.a] = true;
      if (mt.b != null) in_bracket[mt.b] = true;
    });
    return { size: size, rounds: rounds, final: final, third: third, podium: podium, order: order, in_bracket: in_bracket };
  }

  function svg_match(m, sim, br, mt, x, y, sel_idx, label) {
    var cw = 108, nh = 38;
    var has_sel = sel_idx != null && (mt.a === sel_idx || mt.b === sel_idx);
    var dim = br.in_bracket[sel_idx] && !has_sel;
    var g = '<g class="ol-mt' + (has_sel ? ' ol-mt-sel' : '') + (dim ? ' ol-dim' : '') + '" transform="translate(' + x + ',' + y + ')">';
    if (label) g += '<text class="ol-svg-lbl" x="2" y="-6">' + esc(label) + '</text>';
    g += '<rect class="ol-mt-box" x="0" y="0" width="' + cw + '" height="' + nh + '" rx="6"/>';
    g += '<line class="ol-mt-div" x1="0" y1="' + (nh / 2) + '" x2="' + cw + '" y2="' + (nh / 2) + '"/>';
    [[mt.a, mt.pa], [mt.b, mt.pa == null ? null : 1 - mt.pa]].forEach(function (side, k) {
      var idx = side[0];
      var ry = k * (nh / 2);
      if (idx == null) {
        g += '<text class="ol-svg-t ol-muted-t" x="6" y="' + (ry + 14) + '">bye</text>';
        return;
      }
      var row = m.rows[idx];
      var win = mt.w === idx;
      var me = idx === sel_idx;
      g += '<g class="ol-br-row' + (me ? ' ol-br-me' : '') + (win ? ' ol-br-win' : '') + '" data-pid="' + esc(row.id) + '">' +
        '<title>' + esc(row.name) + '</title>' +
        '<rect class="ol-br-hit" x="1" y="' + (ry + 1) + '" width="' + (cw - 2) + '" height="' + (nh / 2 - 2) + '" rx="4"/>' +
        '<text class="ol-svg-t ol-nm" x="6" y="' + (ry + 14) + '">' + esc(trunc(row.name, 7)) + '</text>' +
        '<text class="ol-svg-t ol-sc" x="78" y="' + (ry + 14) + '" text-anchor="end">' + fmt(sim.mean_final[idx]) + '</text>' +
        (side[1] == null ? '' : '<text class="ol-svg-t ol-pc" x="104" y="' + (ry + 14) + '" text-anchor="end">' + Math.round(side[1] * 100) + '%</text>') +
        '</g>';
    });
    return g + '</g>';
  }

  function render_bracket_svg(m, sim, br, sel_idx) {
    var cw = 108, nh = 38, gap = 8, step = 50, top = 22;
    var nr = br.rounds.length;
    var off = (3 - nr) * (cw + gap) / 2;
    function col_x(r) { return off + r * (cw + gap); }
    var cy = [];
    var ys = [];
    br.rounds.forEach(function (rd, r) {
      ys[r] = rd.map(function (mt, i) {
        if (r === 0) return top + i * step;
        return (ys[r - 1][2 * i] + ys[r - 1][2 * i + 1]) / 2;
      });
    });
    var body = '';
    var heads = nr === 3 ? ['Quarters', 'Semis', 'Final'] : nr === 2 ? ['Semis', 'Final'] : ['Final'];
    heads.forEach(function (h, r) {
      body += '<text class="ol-svg-lbl" x="' + (col_x(r) + 2) + '" y="12">' + h + '</text>';
    });
    var links = '';
    for (var r = 0; r < nr - 1; r++) {
      br.rounds[r].forEach(function (mt, i) {
        var x1 = col_x(r) + cw, y1 = ys[r][i] + nh / 2;
        var x2 = col_x(r + 1), y2 = ys[r + 1][Math.floor(i / 2)] + nh / 2;
        var xm = x1 + gap / 2;
        var on = sel_idx != null && mt.w === sel_idx;
        links += '<path class="ol-link' + (on ? ' ol-link-on' : '') + '" d="M' + x1 + ' ' + y1 + 'H' + xm + 'V' + y2 + 'H' + x2 + '"/>';
      });
    }
    var nodes = '';
    br.rounds.forEach(function (rd, r) {
      rd.forEach(function (mt, i) { nodes += svg_match(m, sim, br, mt, col_x(r), ys[r][i], sel_idx, null); });
    });
    var bottom = ys[nr - 1][0] + nh;
    if (br.third) {
      var ty = ys[nr - 1][0] + nh + 34;
      nodes += svg_match(m, sim, br, br.third, col_x(nr - 1), ty, sel_idx, '3rd place');
      bottom = ty + nh;
    }
    var sy = bottom + 18;
    var medals = ['🥇 1st', '🥈 2nd', '🥉 3rd'];
    var strip = '';
    br.podium.forEach(function (idx, k) {
      if (k === 2 && !br.third) return;
      var x = k * 116;
      var me = idx != null && idx === sel_idx;
      var dim = br.in_bracket[sel_idx] && !me;
      strip += '<g class="ol-slot-g' + (me ? ' ol-slot-sel' : '') + (dim ? ' ol-dim' : '') + '" transform="translate(' + x + ',' + sy + ')">' +
        '<rect class="ol-mt-box ol-slot-box ol-slot-box-' + (k + 1) + '" x="0" y="0" width="108" height="40" rx="8"/>' +
        '<text class="ol-svg-t ol-slot-l" x="7" y="15">' + medals[k] + '</text>';
      if (idx != null) {
        strip += '<g class="ol-br-row" data-pid="' + esc(m.rows[idx].id) + '"><rect class="ol-br-hit" x="1" y="19" width="106" height="20" rx="4"/>' +
          '<text class="ol-svg-t ol-nm" x="7" y="33">' + esc(trunc(m.rows[idx].name, 7)) + '</text>' +
          '<text class="ol-svg-t ol-sc" x="102" y="33" text-anchor="end">' + fmt(sim.mean_final[idx]) + '</text></g>';
      } else strip += '<text class="ol-svg-t ol-muted-t" x="7" y="33">-</text>';
      strip += '</g>';
    });
    var h = sy + 40 + 2;
    var stem = '';
    var fx = col_x(nr - 1) + cw / 2;
    stem += '<path class="ol-link ol-link-dash" d="M' + fx + ' ' + (ys[nr - 1][0] + nh) + 'V' + (br.third ? ys[nr - 1][0] + nh + 14 : sy - 8) + '"/>';
    return '<svg class="ol-svg" viewBox="0 0 340 ' + h + '" role="img" aria-label="Projected podium bracket">' +
      body + links + stem + nodes + strip + '</svg>';
  }

  function render_bracket(m, r, sim, ri) {
    var h = '<div class="ol-section"><div class="ol-h">Podium bracket <span class="ol-tag">Projected</span></div>';
    if (!sim.sims) return h + '<div class="ol-muted">Needs submitted teams to project.</div></div>';
    h += '<div class="ol-sel-probs">' + [1, 2, 3, 4].map(function (p) {
      return '<div class="ol-prob"><div class="ol-prob-v">' + pct(sim.res[ri][p]) + '</div><div class="ol-stat-l">' + (p === 4 ? 'Top 3' : ordinal(p)) + '</div></div>';
    }).join('') + '</div>';
    var br = build_bracket(m, sim);
    if (!br) return h + '<div class="ol-muted">Not enough players for a bracket.</div></div>';
    h += '<div class="ol-svgwrap">' + render_bracket_svg(m, sim, br, ri) + '</div>';
    if (!br.in_bracket[ri]) {
      var rank_proj = br.order.indexOf(ri) + 1;
      h += '<div class="ol-pin"><span class="ol-pin-n">' + esc(r.name) + '</span><span class="ol-sub">proj #' + rank_proj + ', ~' + fmt(sim.mean_final[ri]) + ' pts</span>' +
        '<span class="ol-pin-v">' + [1, 2, 3].map(function (p) { return ordinal(p) + ' ' + pct(sim.res[ri][p]); }).join(' · ') + '</span></div>';
    }
    h += '<div class="ol-note">Top ' + br.size + ' by projected score from ' + sim.sims + (sim.meta ? ' model simulations;' : ' seeded runs;') + ' % is head-to-head win rate. Tap a name to switch player.</div>';
    return h + '</div>';
  }

  function alloc_need(m, r, an, pl) {
    var out = {};
    var ids = an.alive_team;
    var gap = Math.max(0, pl.gap);
    var ws = ids.map(function (id) {
      var ex = m.qexp && m.qexp[id] != null ? m.qexp[id] : null;
      return Math.max(0.1, ex != null ? ex : m.qinfo[id].ability);
    });
    var sw = ws.reduce(function (s, v) { return s + v; }, 0);
    ids.forEach(function (id, i) { out[id] = sw > 0 ? Math.ceil(gap * ws[i] / sw) : 0; });
    return out;
  }

  function need_cell(m, v, ahead) {
    if (v == null) return '<td class="ol-nd ol-nd-na">-</td>';
    if (ahead) return '<td class="ol-nd ol-nd-ok"><b>✓</b></td>';
    return '<td class="ol-nd"><b>+' + v + '</b><span class="ol-sub">≈' + fmt(v / m.remaining, 1) + '/ep</span></td>';
  }

  function render_queens(m, r, an) {
    var h = '<div class="ol-section"><div class="ol-h">Your queens <span class="ol-tag">Needs for podium</span></div>';
    if (!r.team.length) return h + '<div class="ol-muted">No team submitted.</div></div>';
    var allocs = [1, 2, 3].map(function (p) { return an.places[p - 1] ? alloc_need(m, r, an, an.places[p - 1]) : null; });
    h += '<table class="ol-table"><thead><tr><th class="ol-th-q">Queen</th><th>Pts</th>' +
      [1, 2, 3].map(function (p) { return '<th><span class="ol-place ol-place-' + p + '">' + ordinal(p) + '</span></th>'; }).join('') +
      '</tr></thead><tbody>';
    r.team.forEach(function (id) {
      var qi = m.qinfo[id];
      h += '<tr class="' + (qi.alive ? '' : 'ol-dead') + '"><td class="ol-qn"><span class="ol-dot" style="background:' + esc(qi.q.color || '#888') + '"></span>' + esc(qi.q.name) +
        '<div class="ol-sub">' + (qi.alive ? 'Alive' : 'Out' + (qi.q.eliminatedEp ? ' ep ' + qi.q.eliminatedEp : '')) + '</div></td><td class="ol-pts">' + fmt(qi.total) + '</td>';
      for (var p = 1; p <= 3; p++) {
        var pl = an.places[p - 1];
        if (!pl || !qi.alive || m.finished) { h += need_cell(m, null); continue; }
        h += need_cell(m, allocs[p - 1][id], pl.gap <= 0);
      }
      h += '</tr>';
    });
    h += '<tr class="ol-total"><td class="ol-qn">Team<div class="ol-sub">' + fmt(r.total) + ' pts</div></td><td class="ol-pts">' + fmt(r.total) + '</td>';
    for (var p2 = 1; p2 <= 3; p2++) {
      var pt = an.places[p2 - 1];
      if (!pt) { h += '<td class="ol-nd ol-nd-na">-</td>'; continue; }
      var main = m.finished ? '' : pt.gap <= 0 ? '✓' : '+' + Math.ceil(pt.gap);
      var sub = m.finished || m.remaining === 0 || pt.gap <= 0 ? '' : '≈' + fmt(pt.need_pp, 1) + '/ep';
      h += '<td class="ol-nd"><b>' + main + '</b><span class="ol-sub">' + sub + '</span><span class="ol-st ol-st-' + pt.st.k + '"><i></i>' + esc(pt.st.t) + '</span></td>';
    }
    h += '</tr></tbody></table>';
    h += '<div class="ol-note">Estimates: target is the current rival at that place plus the field\'s pace; each queen\'s share follows her expected output.</div>';
    return h + '</div>';
  }

  function default_player(m) {
    if (selected_id != null && m.rows.some(function (r) { return r.id === selected_id; })) return selected_id;
    var cur = null;
    if (typeof SB !== 'undefined' && SB && typeof SB.getCurrentPlayer === 'function') {
      try { cur = SB.getCurrentPlayer(); } catch (e) { cur = null; }
    }
    if (cur && m.rows.some(function (r) { return r.id === cur.id; })) return cur.id;
    if (typeof state !== 'undefined' && state && m.rows.some(function (r) { return r.id === state.viewingPlayer; })) return state.viewingPlayer;
    return m.rows[0] ? m.rows[0].id : null;
  }

  function draw_outlook(el) {
    if (!el) return;
    var m;
    try { m = build_model(); } catch (err) {
      el.innerHTML = '<div class="outlook"><div class="ol-muted">Outlook unavailable: data not loaded.</div></div>';
      return;
    }
    if (!m.rows.length) {
      el.innerHTML = '<div class="outlook"><div class="ol-section"><div class="ol-h">Outlook</div><div class="ol-muted">No players yet.</div></div></div>';
      return;
    }
    var sid = default_player(m);
    selected_id = sid;
    var ri = 0;
    m.rows.forEach(function (x, i) { if (x.id === sid) ri = i; });
    var r = m.rows[ri];

    var sel = '<select class="ol-select" aria-label="Player">' + m.rows.slice().sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); })
      .map(function (x) { return '<option value="' + esc(x.id) + '"' + (x.id === sid ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join('') + '</select>';

    var sim = null;
    if (m.has_teams) {
      var pj = proj_for_league(m);
      try { sim = pj ? model_sim(m, pj) : null; } catch (err2) { sim = null; }
      if (!sim) sim = run_sim(m);
      m.qexp = sim.qexp || null;
    }

    var html = '<div class="outlook">' + render_header(m, r, sel) + (m.has_teams ? render_source(sim) + render_behind(m, sim) : '');
    if (!m.has_teams) html += '<div class="ol-banner">No teams submitted yet; predictions start once teams are in.</div>';
    else if (m.aired === 0) html += '<div class="ol-banner">No episodes aired yet; projections use league-average scoring.</div>';
    if (m.finished) html += '<div class="ol-banner">Season finished. Final standings shown; season-end bonuses are only included if already in the totals.</div>';
    if (m.rows.length < 3) html += '<div class="ol-banner">Fewer than 3 players; some places are unavailable.</div>';

    if (m.has_teams) {
      var an = analyse(m, sim, r, ri);
      html += render_bracket(m, r, sim, ri) + render_queens(m, r, an);
    }
    html += '</div>';
    el.innerHTML = html;

    var root = el.querySelector('.outlook');
    root.addEventListener('click', function (ev) {
      var t = ev.target.closest ? ev.target.closest('[data-pid]') : null;
      if (!t) return;
      var pid = t.getAttribute('data-pid');
      var hit = m.rows.filter(function (x) { return String(x.id) === pid; })[0];
      if (!hit || hit.id === selected_id) return;
      selected_id = hit.id;
      draw_outlook(el);
    });
    var s = el.querySelector('.ol-select');
    if (s) s.addEventListener('change', function () {
      selected_id = isNaN(Number(s.value)) ? s.value : Number(s.value);
      draw_outlook(el);
    });
  }

  window.render_outlook = function (el) {
    if (!el) return;
    var was_loaded = proj.loaded;
    if (was_loaded) draw_outlook(el);
    else el.innerHTML = '<div class="outlook"><div class="ol-muted">Loading outlook…</div></div>';
    load_proj().then(function (changed) {
      if (changed || !was_loaded) draw_outlook(el);
    }).catch(function () { if (!was_loaded) draw_outlook(el); });
  };
})();
