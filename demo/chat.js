// ============================================================
// chat.js — League Chat feature
// Extends app.js by adding a chat screen and patching renderScreen.
// Loaded after app.js in index.html.
// ============================================================

// Demo messages shown when Supabase is not connected
const DEMO_MESSAGES = [
  { id: 1, playerName: 'Mary Grace', playerId: 1, message: 'Myki absolutely ATE that episode 8 runway 🔥', created_at: new Date(Date.now() - 3600000 * 2).toISOString() },
  { id: 2, playerName: 'Jill',       playerId: 4, message: 'Nini Coco came out of NOWHERE with that 15-point episode!!', created_at: new Date(Date.now() - 3600000).toISOString() },
  { id: 3, playerName: 'Emma',       playerId: 13, message: 'Jane Don\'t has been so consistent all season, love her', created_at: new Date(Date.now() - 1800000).toISOString() },
  { id: 4, playerName: 'Jordan',     playerId: 2, message: 'Anyone else feeling great about their top 3 picks? 👑', created_at: new Date(Date.now() - 600000).toISOString() },
];

let _chatMessages  = null;   // null = not loaded yet
let _chatChannel   = null;   // realtime subscription
let _chatSb        = null;   // supabase client (separate from SB module's private one)

function getChatClient() {
  if (_chatSb) return _chatSb;
  if (window.SUPABASE_CONFIG?.url && window.supabase) {
    _chatSb = window.supabase.createClient(
      window.SUPABASE_CONFIG.url,
      window.SUPABASE_CONFIG.anonKey,
      { auth: { flowType: 'implicit' } }
    );
  }
  return _chatSb;
}

function formatChatTime(isoString) {
  const date = new Date(isoString);
  const now  = new Date();
  const diffMs = now - date;
  const diffMins = Math.floor(diffMs / 60000);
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
  return colors[(playerId || 0) % colors.length];
}

function renderChatMessage(msg) {
  const isMine    = msg.playerId === state.viewingPlayer || msg.player_id_int === state.viewingPlayer;
  const name      = msg.playerName || msg.player_name || 'Unknown';
  const initials  = name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();
  const color     = getPlayerColor(msg.playerId || msg.player_id_int);
  const timeStr   = formatChatTime(msg.created_at);

  return `
    <div class="chat-msg ${isMine ? 'chat-msg-mine' : 'chat-msg-other'}">
      ${!isMine ? `<div class="chat-dot" style="background:${color}">${initials}</div>` : ''}
      <div class="chat-bubble-wrap">
        ${!isMine ? `<div class="chat-sender">${name}</div>` : ''}
        <div class="chat-bubble ${isMine ? 'bubble-mine' : 'bubble-other'}">${escapeHtml(msg.message)}</div>
        <div class="chat-time">${timeStr}</div>
      </div>
    </div>
  `;
}

function escapeHtml(str) {
  return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

async function loadChatMessages() {
  const sb = getChatClient();
  if (!sb) {
    _chatMessages = DEMO_MESSAGES;
    return;
  }
  const { data, error } = await sb
    .from('chat_messages')
    .select('id, season_id, player_id, message, created_at')
    .eq('season_id', 1)
    .order('created_at', { ascending: true })
    .limit(100);

  if (error) {
    console.warn('[Chat] load error', error);
    _chatMessages = DEMO_MESSAGES;
    return;
  }

  // Enrich with player names from LEAGUE_PLAYERS
  _chatMessages = (data || []).map(msg => {
    const player = LEAGUE_PLAYERS.find(p => p._uuid === msg.player_id);
    return {
      ...msg,
      playerName:    player?.name || 'League Member',
      player_id_int: player?.id   || null,
    };
  });
}

function subscribeToChatUpdates() {
  const sb = getChatClient();
  if (!sb || _chatChannel) return;
  _chatChannel = sb.channel('chat')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages' },
      payload => {
        const msg = payload.new;
        const player = LEAGUE_PLAYERS.find(p => p._uuid === msg.player_id);
        _chatMessages = (_chatMessages || []).concat({
          ...msg,
          playerName:    player?.name || 'League Member',
          player_id_int: player?.id   || null,
        });
        if (state.currentTab === 'chat') {
          renderChatMessages();
          scrollChatToBottom();
        }
      })
    .subscribe();
}

function renderChatMessages() {
  const list = document.getElementById('chat-message-list');
  if (!list) return;
  const msgs = _chatMessages || [];
  if (msgs.length === 0) {
    list.innerHTML = '<div style="text-align:center;color:var(--text-sub);padding:32px 16px;font-size:13px">No messages yet — say hi! 👋</div>';
  } else {
    list.innerHTML = msgs.map(renderChatMessage).join('');
  }
}

function scrollChatToBottom() {
  const list = document.getElementById('chat-message-list');
  if (list) list.scrollTop = list.scrollHeight;
}

async function renderChat() {
  const screen   = document.getElementById('screen-chat');
  if (!screen) return;

  const session      = window.SB?.getSession();
  const currentPlayer = window.SB?.getCurrentPlayer();
  const canChat      = !!session && !!currentPlayer;
  const sbConfigured = !!(window.SUPABASE_CONFIG?.url);

  screen.innerHTML = `
    <div class="screen-header" style="flex-shrink:0">
      <div class="header-title">💬 League Chat</div>
      <div class="header-sub">${sbConfigured ? (canChat ? `Chatting as ${currentPlayer.name}` : 'Open the ⋮ menu → Account to sign in') : 'Demo mode — messages are local only'}</div>
    </div>

    <div id="chat-message-list" style="
      flex:1;
      overflow-y:auto;
      padding:12px 12px 8px;
      display:flex;
      flex-direction:column;
      gap:10px;
    ">
      <div style="text-align:center;color:var(--text-sub);font-size:12px">Loading…</div>
    </div>

    <div class="chat-input-wrap" style="flex-shrink:0">
      ${canChat || !sbConfigured ? `
        <div style="display:flex;gap:8px;padding:10px 12px;border-top:1px solid var(--card-border)">
          <input type="text" id="chat-input"
            class="login-email-input"
            style="flex:1;margin:0;font-size:14px;padding:9px 12px"
            placeholder="Say something…"
            maxlength="500"
            onkeydown="if(event.key==='Enter')sendChatMessage()"
          />
          <button onclick="sendChatMessage()"
            style="background:linear-gradient(135deg,var(--pink),var(--purple));color:#fff;border:none;border-radius:10px;padding:9px 16px;font-size:14px;font-weight:700;cursor:pointer">
            Send
          </button>
        </div>
      ` : `
        <div style="padding:12px 16px;text-align:center;font-size:12px;color:var(--text-sub);border-top:1px solid var(--card-border)">
          <a href="#" onclick="toggleMeatballMenu();return false;" style="color:var(--pink)">Open the ⋮ menu → Account</a> to join the chat
        </div>
      `}
    </div>
  `;

  if (_chatMessages === null) {
    await loadChatMessages();
  }
  renderChatMessages();
  scrollChatToBottom();
  subscribeToChatUpdates();
}

async function sendChatMessage() {
  const input   = document.getElementById('chat-input');
  const message = input?.value?.trim();
  if (!message) return;

  const currentPlayer = window.SB?.getCurrentPlayer();
  const sb            = getChatClient();
  const session       = window.SB?.getSession();

  // Clear input immediately
  input.value = '';

  if (sb && session) {
    // Post to Supabase — realtime subscription will add it to the list
    const playerUuid = currentPlayer?._uuid;
    if (!playerUuid) { showToast('Cannot find your player record — contact admin'); return; }

    const { error } = await sb.from('chat_messages').insert({
      season_id: 1,
      player_id: playerUuid,
      message,
    });
    if (error) {
      showToast(`❌ ${error.message}`);
      input.value = message; // restore on error
    }
  } else {
    // Demo mode — add locally
    const player = LEAGUE_PLAYERS.find(p => p.id === state.viewingPlayer);
    _chatMessages = (_chatMessages || []).concat({
      id:            Date.now(),
      playerName:    player?.name || 'You',
      player_id_int: state.viewingPlayer,
      message,
      created_at:    new Date().toISOString(),
    });
    renderChatMessages();
    scrollChatToBottom();
  }
}

// ── Patch renderScreen to add chat support ─────────────────
(function() {
  const _orig = renderScreen;
  renderScreen = function(tab) {
    if (tab === 'chat') { renderChat(); return; }
    _orig(tab);
  };
})();

// ── Inject chat-specific CSS ───────────────────────────────
(function injectChatStyles() {
  const style = document.createElement('style');
  style.textContent = `
    #screen-chat {
      display: flex;
      flex-direction: column;
      height: 100%;
      overflow: hidden;
    }
    #screen-chat.active {
      display: flex;
    }
    .chat-msg {
      display: flex;
      gap: 8px;
      align-items: flex-end;
    }
    .chat-msg-mine {
      flex-direction: row-reverse;
    }
    .chat-dot {
      width: 30px;
      height: 30px;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 11px;
      font-weight: 700;
      color: #fff;
      flex-shrink: 0;
    }
    .chat-bubble-wrap {
      max-width: 72%;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .chat-msg-mine .chat-bubble-wrap {
      align-items: flex-end;
    }
    .chat-sender {
      font-size: 10px;
      color: var(--text-sub);
      padding: 0 6px;
      font-weight: 600;
    }
    .chat-bubble {
      padding: 8px 12px;
      border-radius: 16px;
      font-size: 13px;
      line-height: 1.4;
      word-break: break-word;
    }
    .bubble-other {
      background: var(--card);
      border: 1px solid var(--card-border);
      color: var(--text);
      border-bottom-left-radius: 4px;
    }
    .bubble-mine {
      background: linear-gradient(135deg, var(--pink), var(--purple));
      color: #fff;
      border-bottom-right-radius: 4px;
    }
    .chat-time {
      font-size: 9px;
      color: var(--text-sub);
      padding: 0 6px;
    }
    .code-btn-label {
      display: block;
      font-size: 11px;
      font-weight: 600;
      line-height: 1.2;
      white-space: normal;
      text-align: left;
    }
  `;
  document.head.appendChild(style);
})();
