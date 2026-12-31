const DEMO_MESSAGES = [
  { id: 1, playerName: 'Mary Grace', playerId: 1, message: 'Myki absolutely ATE that episode 8 runway 🔥', created_at: new Date(Date.now() - 3600000 * 2).toISOString() },
  { id: 2, playerName: 'Jill',       playerId: 4, message: 'Nini Coco came out of NOWHERE with that 15-point episode!!', created_at: new Date(Date.now() - 3600000).toISOString() },
  { id: 3, playerName: 'Emma',       playerId: 13, message: 'Jane Don\'t has been so consistent all season, love her', created_at: new Date(Date.now() - 1800000).toISOString() },
  { id: 4, playerName: 'Jordan',     playerId: 2, message: 'Anyone else feeling great about their top 3 picks? 👑', created_at: new Date(Date.now() - 600000).toISOString() },
];

const chat_poll_ms = 10000;
let _chatMessages = null;
let chat_league_id = null;
let chat_channel = null;
let chat_realtime_ok = false;
let chat_poll_timer = null;
let chat_loading = false;
let chat_load_error = '';
let chat_pending_seq = 0;
const chat_names = {};

function getChatClient() {
  return window.SB?.client ? window.SB.client() : null;
}

function chat_is_live() {
  return !!window.SUPABASE_CONFIG?.url && !state.sample;
}

function chat_league() {
  return state.leagueSession?.leagueId ?? null;
}

function chat_season() {
  return state.leagueSession?.seasonId ?? null;
}

function chat_my_profile() {
  return typeof window.my_player_profile === 'function' ? window.my_player_profile() : null;
}

function formatChatTime(isoString) {
  const date = new Date(isoString);
  const diffMins = Math.floor((new Date() - date) / 60000);
  if (diffMins < 1)   return 'just now';
  if (diffMins < 60)  return `${diffMins}m ago`;
  const diffHrs = Math.floor(diffMins / 60);
  if (diffHrs < 24)   return `${diffHrs}h ago`;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function getPlayerColor(playerId) {
  const colors = ['#FF6B9D','#A78BFA','#34D399','#FB923C','#F87171',
                  '#818CF8','#FBBF24','#F472B6','#2DD4BF','#FCD34D',
                  '#60A5FA','#C084FC','#4ADE80','#F9A8D4','#6EE7B7',
                  '#FCA5A5','#93C5FD','#D8B4FE','#86EFAC','#FDA4AF'];
  const s = String(playerId ?? '0');
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return colors[h % colors.length];
}

function escapeHtml(str) {
  return String(str == null ? '' : str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function chat_name_for(msg) {
  if (!chat_is_live()) return msg.playerName || 'Unknown';
  const lp = LEAGUE_PLAYERS.find(p => p._uuid === msg.player_id);
  return lp?.name || chat_names[msg.player_id] || 'League Member';
}

function chat_is_mine(msg) {
  if (!chat_is_live()) return msg.player_id_int === state.viewingPlayer;
  const me = chat_my_profile();
  return !!me && msg.player_id === me.id;
}

function chat_image_ok(data) {
  return typeof data === 'string' && /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+\/=]+$/.test(data);
}

window.chat_send_image = function chat_send_image(data) {
  const block = chat_block_reason();
  if (block) { showToast(block, true); return; }
  chat_pending_seq += 1;
  const pending = {
    id: null, local_id: 'l' + chat_pending_seq, chat_state: 'sending',
    player_id: chat_my_profile().id, message: '', image: data, created_at: new Date().toISOString(),
  };
  (_chatMessages = _chatMessages || []).push(pending);
  chat_refresh_list(false);
  chat_insert(pending);
};

function chat_sticker_ok(data) {
  return typeof data === 'string' && /^data:image\/(webp|png);base64,[A-Za-z0-9+\/=]+$/.test(data);
}

window.chat_send_sticker = function chat_send_sticker(data) {
  const block = chat_block_reason();
  if (block) { showToast(block, true); return; }
  chat_pending_seq += 1;
  const pending = {
    id: null, local_id: 'l' + chat_pending_seq, chat_state: 'sending',
    player_id: chat_my_profile().id, message: '', sticker: data, created_at: new Date().toISOString(),
  };
  (_chatMessages = _chatMessages || []).push(pending);
  chat_refresh_list(false);
  chat_insert(pending);
};

function renderChatMessage(msg) {
  const mine     = chat_is_mine(msg);
  const name     = chat_name_for(msg);
  const initials = name.split(' ').filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase();
  const color    = getPlayerColor(msg.player_id ?? msg.playerId);
  let meta = `<div class="chat-time">${formatChatTime(msg.created_at)}</div>`;
  if (msg.chat_state === 'sending') meta = '<div class="chat-time">Sending…</div>';
  if (msg.chat_state === 'failed') meta = '<div class="chat-time chat-failed">Message failed — tap to retry</div>';
  const retry = msg.chat_state === 'failed' ? ` onclick="chat_retry('${escapeHtml(msg.local_id)}')" role="button"` : '';
  return `
    <div class="chat-msg ${mine ? 'chat-msg-mine' : 'chat-msg-other'}${msg.chat_state ? ' chat-' + msg.chat_state : ''}"${retry}>
      ${!mine ? `<div class="chat-dot" style="background:${color}">${escapeHtml(initials)}</div>` : ''}
      <div class="chat-bubble-wrap">
        ${!mine ? `<div class="chat-sender">${escapeHtml(name)}</div>` : ''}
        ${chat_sticker_ok(msg.sticker)
          ? `<img class="chat-sticker" src="${msg.sticker}" alt="sticker">`
          : chat_image_ok(msg.image)
          ? `<img class="chat-image" src="${msg.image}" alt="photo">`
          : `<div class="chat-bubble ${mine ? 'bubble-mine' : 'bubble-other'}">${escapeHtml(msg.message)}</div>`}
        ${meta}
      </div>
    </div>
  `;
}

async function chat_fill_names(rows) {
  const sb = getChatClient();
  const missing = [...new Set(rows.map(r => r.player_id).filter(id => id && !chat_names[id]
    && !LEAGUE_PLAYERS.some(p => p._uuid === id)))];
  if (!sb || !missing.length) return;
  const { data } = await sb.from('players').select('id, display_name').in('id', missing);
  (data || []).forEach(p => { chat_names[p.id] = p.display_name; });
}

function chat_merge(rows) {
  const list = _chatMessages || [];
  const have = new Set(list.filter(m => m.id != null).map(m => m.id));
  const mine_pending = list.filter(m => m.chat_state);
  rows.forEach(r => {
    if (have.has(r.id)) return;
    have.add(r.id);
    const twin = mine_pending.findIndex(m => m.chat_state === 'sending' && m.player_id === r.player_id && m.message === r.message && (m.sticker || null) === (r.sticker || null) && (m.image || null) === (r.image || null));
    if (twin >= 0) list.splice(list.indexOf(mine_pending[twin]), 1);
    list.push(r);
  });
  const real = list.filter(m => !m.chat_state).sort((a, b) => a.id - b.id);
  _chatMessages = real.concat(list.filter(m => m.chat_state));
}

const chat_optional_cols = ['sticker', 'image'];
const chat_missing_cols = new Set();

function chat_select_cols() {
  return ['id', 'league_id', 'season_id', 'player_id', 'message']
    .concat(chat_optional_cols.filter(c => !chat_missing_cols.has(c)), ['created_at']).join(', ');
}

function chat_missing_col(error) {
  const m = String(error?.message || '').match(/column chat_messages\.(\w+) does not exist|Could not find the '(\w+)' column/);
  const col = m && (m[1] || m[2]);
  return col && chat_optional_cols.includes(col) && !chat_missing_cols.has(col) ? col : null;
}

async function chat_fetch(after_id) {
  const sb = getChatClient();
  const league_id = chat_league();
  if (!sb || league_id == null) return { error: { message: 'no_league' } };
  let data = null;
  let error = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    let q = sb.from('chat_messages').select(chat_select_cols()).eq('league_id', league_id);
    q = after_id ? q.gt('id', after_id).order('id', { ascending: true }).limit(200)
                 : q.order('id', { ascending: false }).limit(100);
    ({ data, error } = await q);
    const col = error ? chat_missing_col(error) : null;
    if (!col) break;
    chat_missing_cols.add(col);
  }
  if (error) return { error };
  const rows = after_id ? (data || []) : (data || []).slice().reverse();
  await chat_fill_names(rows);
  return { rows };
}

function chat_last_id() {
  const ids = (_chatMessages || []).filter(m => !m.chat_state).map(m => m.id);
  return ids.length ? Math.max(...ids) : 0;
}

async function loadChatMessages() {
  if (!chat_is_live()) { _chatMessages = DEMO_MESSAGES.map(m => ({ ...m, player_id_int: m.playerId })); return; }
  chat_loading = true;
  const { rows, error } = await chat_fetch(0);
  chat_loading = false;
  if (error) {
    console.warn('[Chat] load error', error);
    chat_load_error = error.message || 'Could not load messages.';
    if (_chatMessages === null) _chatMessages = [];
    return;
  }
  chat_load_error = '';
  _chatMessages = [];
  chat_merge(rows);
}

async function chat_poll() {
  if (state.currentTab !== 'chat' || state.phase !== 'app' || chat_league() == null) return;
  const { rows, error } = await chat_fetch(chat_last_id());
  if (error) { chat_load_error = error.message || 'Could not refresh messages.'; render_chat_status(); return; }
  if (chat_load_error) { chat_load_error = ''; render_chat_status(); }
  if (rows.length) { chat_merge(rows); chat_refresh_list(true); }
}

function chat_start_polling() {
  if (chat_poll_timer) return;
  chat_poll_timer = setInterval(chat_poll, chat_poll_ms);
}

function chat_stop_polling() {
  if (chat_poll_timer) clearInterval(chat_poll_timer);
  chat_poll_timer = null;
}

function subscribeToChatUpdates() {
  const sb = getChatClient();
  const league_id = chat_league();
  if (!sb || league_id == null || chat_channel) return;
  chat_start_polling();
  try {
    chat_channel = sb.channel(`chat_${league_id}`)
      .on('postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'chat_messages', filter: `league_id=eq.${league_id}` },
        async payload => {
          const row = payload.new;
          await chat_fill_names([row]);
          chat_merge([row]);
          if (state.currentTab === 'chat') chat_refresh_list(true);
        })
      .subscribe(status => {
        chat_realtime_ok = status === 'SUBSCRIBED';
        if (chat_realtime_ok) {
          chat_stop_polling();
          chat_poll();
        } else if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(status)) {
          console.info('[chat] realtime unavailable (' + status + '), polling every 10s');
          chat_start_polling();
        }
      });
  } catch (e) {
    console.warn('[Chat] realtime failed', e);
    chat_channel = null;
  }
}

window.reset_chat = function reset_chat() {
  chat_stop_polling();
  if (chat_channel) {
    try { getChatClient()?.removeChannel(chat_channel); } catch (e) { console.warn('[Chat] unsubscribe failed', e); }
  }
  chat_channel = null;
  chat_realtime_ok = false;
  chat_league_id = null;
  chat_load_error = '';
  _chatMessages = null;
};

function chat_list_near_bottom(list) {
  return list.scrollHeight - list.scrollTop - list.clientHeight < 80;
}

function renderChatMessages() {
  const list = document.getElementById('chat-message-list');
  if (!list) return;
  const msgs = _chatMessages || [];
  list.innerHTML = msgs.length
    ? msgs.map(renderChatMessage).join('')
    : '<div class="chat-empty">No messages yet — say hi! 👋</div>';
}

function chat_refresh_list(keep_pos) {
  const list = document.getElementById('chat-message-list');
  if (!list) return;
  const stick = !keep_pos || chat_list_near_bottom(list);
  renderChatMessages();
  if (stick) scrollChatToBottom();
}

function scrollChatToBottom() {
  const list = document.getElementById('chat-message-list');
  if (list) list.scrollTop = list.scrollHeight;
}

function chat_block_reason() {
  if (state.sample) return 'Join a league to chat.';
  if (!chat_is_live()) return '';
  if (!window.SB?.getSession()) return 'Sign in to chat.';
  if (chat_league() == null) return 'Join a league to chat.';
  if (!chat_my_profile()) return 'You need to choose your name first. Open the ⋮ menu to pick your team.';
  return '';
}

function render_chat_status() {
  const el = document.getElementById('chat-status');
  if (!el) return;
  const block = chat_block_reason();
  const text = block || chat_load_error;
  el.textContent = text;
  el.classList.toggle('show', !!text);
}

async function renderChat() {
  const screen = document.getElementById('screen-chat');
  if (!screen) return;

  const live = chat_is_live();
  const profile = chat_my_profile();
  const block = chat_block_reason();
  if (live && chat_league_id !== chat_league()) {
    window.reset_chat();
    chat_league_id = chat_league();
  }

  screen.innerHTML = `
    <div class="screen-header chat-head">
      <div class="header-title">💬 League Chat</div>
      <div class="header-sub">${live ? (block ? 'Read-only' : `Chatting as ${escapeHtml(profile.display_name)}`) : (state.sample ? 'Sample chat — join a league to talk' : 'Demo mode — messages are local only')}</div>
    </div>
    <div id="chat-status" class="chat-status"></div>
    <div id="chat-message-list" class="chat-list">
      <div class="chat-empty">Loading…</div>
    </div>
    <div id="sticker-tray" class="sticker_tray"></div>
    <div class="chat-input-row">
      ${live && !block ? '<button class="chat-sticker-btn" onclick="chat_pick_image()" aria-label="Send a photo">📷</button><button class="chat-sticker-btn" onclick="toggle_sticker_tray()" aria-label="Stickers"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12.5V8a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v8a4 4 0 0 0 4 4h4.5"/><path d="M20 12.5c-4.5 0-7.5 2.5-7.5 7.5"/><path d="M20 12.5L12.5 20"/></svg></button>' : ''}
      <input type="text" id="chat-input" class="login-email-input chat-input"
        placeholder="${block ? escapeHtml(block) : 'Say something…'}" maxlength="500" enterkeyhint="send"
        ${block ? 'disabled' : ''}
        onkeydown="if(event.key==='Enter')sendChatMessage()" />
      <button class="chat-send" ${block ? 'disabled' : ''} onclick="sendChatMessage()">Send</button>
    </div>
  `;
  render_chat_status();

  if (_chatMessages === null) await loadChatMessages();
  if (state.currentTab !== 'chat') return;
  render_chat_status();
  renderChatMessages();
  scrollChatToBottom();
  if (live && window.SB?.getSession() && chat_league() != null) subscribeToChatUpdates();
}

async function chat_insert(pending) {
  const sb = getChatClient();
  let data = null;
  let error = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const row = {
      league_id: chat_league(),
      season_id: chat_season(),
      player_id: pending.player_id,
      message: pending.message,
    };
    if (pending.sticker && !chat_missing_cols.has('sticker')) row.sticker = pending.sticker;
    if (pending.image && !chat_missing_cols.has('image')) row.image = pending.image;
    ({ data, error } = await sb.from('chat_messages').insert(row).select(chat_select_cols()).single());
    const col = error ? chat_missing_col(error) : null;
    if (!col) break;
    chat_missing_cols.add(col);
  }
  const list = _chatMessages || [];
  const at = list.findIndex(m => m.local_id === pending.local_id);
  if (error) {
    console.warn('[Chat] send failed', error);
    if (at >= 0) list[at].chat_state = 'failed';
    chat_refresh_list(false);
    showToast('Message failed — tap it to retry', true);
    return;
  }
  if (at >= 0) list.splice(at, 1);
  chat_merge([data]);
  chat_refresh_list(false);
}

function chat_retry(local_id) {
  const pending = (_chatMessages || []).find(m => m.local_id === local_id);
  if (!pending || pending.chat_state !== 'failed') return;
  pending.chat_state = 'sending';
  chat_refresh_list(false);
  chat_insert(pending);
}

async function sendChatMessage() {
  const input = document.getElementById('chat-input');
  const message = input?.value?.trim();
  if (!message) return;

  if (!chat_is_live()) {
    const player = LEAGUE_PLAYERS.find(p => p.id === state.viewingPlayer);
    _chatMessages = (_chatMessages || []).concat({
      id: Date.now(), playerName: player?.name || 'You', player_id_int: state.viewingPlayer,
      message, created_at: new Date().toISOString(),
    });
    input.value = '';
    renderChatMessages();
    scrollChatToBottom();
    return;
  }

  const block = chat_block_reason();
  if (block) { showToast(block, true); return; }
  input.value = '';
  chat_pending_seq += 1;
  const pending = {
    id: null, local_id: 'l' + chat_pending_seq, chat_state: 'sending',
    player_id: chat_my_profile().id, message, created_at: new Date().toISOString(),
  };
  (_chatMessages = _chatMessages || []).push(pending);
  chat_refresh_list(false);
  chat_insert(pending);
}

(function() {
  const _orig = renderScreen;
  renderScreen = function(tab) {
    if (tab === 'chat') { renderChat(); return; }
    _orig(tab);
  };
})();

(function injectChatStyles() {
  const style = document.createElement('style');
  style.textContent = `
    #screen-chat.active { display: flex; flex-direction: column; overflow: hidden; }
    .chat-head { flex-shrink: 0; }
    .chat-status { display: none; flex-shrink: 0; padding: 8px 14px; font-size: 12px; color: #ffb4bf; background: rgba(255,59,48,0.12); border-bottom: 0.5px solid rgba(255,59,48,0.3); }
    .chat-status.show { display: block; }
    .chat-list { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain; padding: 12px 12px 8px; display: flex; flex-direction: column; gap: 10px; }
    .chat-empty { text-align: center; color: var(--text-sub); padding: 32px 16px; font-size: 13px; }
    .chat-input-row { flex-shrink: 0; display: flex; gap: 8px; padding: 10px 12px; border-top: 1px solid var(--card-border); background: var(--bg); }
    .chat-input { flex: 1; min-width: 0; margin: 0; font-size: 16px; padding: 9px 12px; }
    .chat-send { flex-shrink: 0; background: linear-gradient(135deg,var(--pink),var(--purple)); color: #fff; border: none; border-radius: 10px; padding: 9px 16px; font-size: 14px; font-weight: 700; font-family: inherit; cursor: pointer; }
    .chat-send:disabled { opacity: 0.4; cursor: default; }
    .chat-msg { display: flex; gap: 8px; align-items: flex-end; min-width: 0; }
    .chat-msg-mine { flex-direction: row-reverse; }
    .chat-sending .chat-bubble { opacity: 0.6; }
    .chat-time.chat-failed { color: #ff4d6d; font-weight: 700; }
    .chat-msg[role=button] { cursor: pointer; }
    .chat-dot { width: 30px; height: 30px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 700; color: #fff; flex-shrink: 0; }
    .chat-bubble-wrap { max-width: 78%; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
    .chat-msg-mine .chat-bubble-wrap { align-items: flex-end; }
    .chat-sender { font-size: 10px; color: var(--text-sub); padding: 0 6px; font-weight: 600; }
    .chat-bubble { padding: 8px 12px; border-radius: 16px; font-size: 14px; line-height: 1.4; overflow-wrap: anywhere; }
    .bubble-other { background: var(--card); border: 1px solid var(--card-border); color: var(--text); border-bottom-left-radius: 4px; }
    .bubble-mine { background: linear-gradient(135deg, var(--pink), var(--purple)); color: #fff; border-bottom-right-radius: 4px; }
    .chat-time { font-size: 10px; color: var(--text-sub); padding: 0 6px; }
    .chat-image { max-width: 220px; max-height: 280px; border-radius: 14px; display: block; object-fit: contain; background: rgba(255,255,255,0.04); }
    .chat-sticker, .chat-image { -webkit-touch-callout: none; user-select: none; -webkit-user-select: none; }
    .chat-sticker { width: 140px; height: 140px; object-fit: contain; display: block; }
    .chat-sticker-btn { flex-shrink: 0; display: flex; align-items: center; justify-content: center; width: 42px; border: none; border-radius: 10px; background: rgba(255,255,255,0.08); font-size: 20px; cursor: pointer; }
    .code-btn-label { display: block; font-size: 11px; font-weight: 600; line-height: 1.2; white-space: normal; text-align: left; }
  `;
  document.head.appendChild(style);
})();
