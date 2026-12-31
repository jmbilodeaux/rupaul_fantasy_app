(function () {
  function league_id() {
    return state.leagueSession?.leagueId ?? null;
  }

  function skip_key() {
    const uid = window.SB?.getSession?.()?.user?.id || '';
    return `link_past_skip_${uid}_${league_id()}`;
  }

  function skipped() {
    try { return localStorage.getItem(skip_key()) === '1'; } catch (e) { return false; }
  }

  function remember_skip() {
    try { localStorage.setItem(skip_key(), '1'); } catch (e) { /* non-fatal */ }
  }

  function shell(body) {
    return `
      <div class="screen-header">
        <button class="back-btn" onclick="backToMain()">←</button>
        <div class="screen-title">Link my past season</div>
      </div>
      <div style="padding:16px;display:flex;flex-direction:column;gap:12px">${body}</div>`;
  }

  function row_html(r) {
    const name = esc_html(r.display_name);
    return r.mine
      ? `<div class="tp_row"><span class="tp_row_name">${name}</span>
           <button class="btn" style="min-height:36px" onclick="unlink_past_player('${r.player_id}')">Unlink</button></div>`
      : `<button class="tp_row" onclick="claim_past_player('${r.player_id}')">
           <span class="tp_row_name">${name}</span><span class="tp_row_go">This is me</span></button>`;
  }

  window.render_link_past = async function render_link_past(el) {
    if (!el) return;
    el.innerHTML = shell('<p class="auth_hint">Loading…</p>');
    const { data, error } = await window.SB.pastPlayerChoices(league_id());
    if (error) { el.innerHTML = shell(`<p class="auth_hint">Could not load names: ${esc_html(error.message || 'error')}</p>`); return; }
    const mine = data.filter(r => r.mine);
    const body = `
      <p class="auth_hint">Find your name in ${esc_html(state.leagueSession?.leagueName || 'this league')}. This only connects your account to that season's results on your Profile. It does not change your profile name.</p>
      ${data.length ? `<div>${data.map(row_html).join('')}</div>` : '<p class="auth_hint">No names are available to link.</p>'}
      ${mine.length ? '' : '<button class="link-btn" onclick="skip_link_past()">Not now</button>'}`;
    el.innerHTML = shell(body);
  };

  window.claim_past_player = async function claim_past_player(player_id) {
    const { error } = await window.SB.claimPastPlayer(league_id(), player_id);
    if (error) { showToast('❌ ' + (error.message || 'Could not link')); return; }
    showToast('✅ Linked. Find it on your Profile.');
    if (typeof window.reset_profile_history === 'function') window.reset_profile_history();
    window.render_link_past(document.getElementById('screen-settings'));
  };

  window.unlink_past_player = async function unlink_past_player(player_id) {
    const { error } = await window.SB.unlinkPastPlayer(player_id);
    if (error) { showToast('❌ ' + (error.message || 'Could not unlink')); return; }
    if (typeof window.reset_profile_history === 'function') window.reset_profile_history();
    window.render_link_past(document.getElementById('screen-settings'));
  };

  window.skip_link_past = function skip_link_past() {
    remember_skip();
    backToMain();
  };

  window.prompt_link_past = async function prompt_link_past() {
    if (state.sample || skipped()) return;
    const status = typeof my_team_status === 'function' ? my_team_status() : 'locked';
    if (status === 'locked') return;
    const { data } = await window.SB.pastPlayerChoices(league_id());
    if (!data.length || data.some(r => r.mine)) return;
    renderMeatballSection('link-past');
  };
})();
