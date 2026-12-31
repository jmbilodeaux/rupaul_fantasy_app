(function () {
  const size_steps = [256, 192, 128];
  const max_chars = 95000;
  const limit = 50;
  const recent_key = 'sticker_recent';

  let items = [];
  let loaded = false;
  let loading = false;
  let press_timer = null;
  let pressed = false;
  let editor = { img: null, shape: 'rounded', outline: true, zoom: 1, ox: 0, oy: 0, drag: null };

  function client() {
    return window.SB?.client ? window.SB.client() : null;
  }

  function tray_el() {
    return document.getElementById('sticker-tray');
  }

  function get_recent() {
    try { return JSON.parse(localStorage.getItem(recent_key) || '[]'); } catch (e) { return []; }
  }

  function set_recent(ids) {
    try { localStorage.setItem(recent_key, JSON.stringify(ids.slice(0, 20))); } catch (e) { /* non-fatal */ }
  }

  function sorted() {
    const recent = get_recent();
    const rank = id => { const i = recent.indexOf(id); return i < 0 ? 99 : i; };
    return [...items].sort((a, b) => (b.fav ? 1 : 0) - (a.fav ? 1 : 0) || rank(a.id) - rank(b.id) || b.id - a.id);
  }

  async function load_items() {
    const sb = client();
    if (!sb || loading) return;
    loading = true;
    const { data, error } = await sb.from('my_stickers').select('id, data, fav').order('id', { ascending: false });
    loading = false;
    if (error) {
      loaded = false;
      showToast('Stickers are not set up yet', true);
      return;
    }
    items = data || [];
    loaded = true;
    render_tray();
  }

  const add_icon = '<svg viewBox="0 0 24 24"><path d="M20 12.5V8a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v8a4 4 0 0 0 4 4h4.5"/><path d="M20 12.5c-4.5 0-7.5 2.5-7.5 7.5"/><path d="M20 12.5L12.5 20"/></svg>';

  function render_tray() {
    const el = tray_el();
    if (!el) return;
    const list = sorted();
    el.innerHTML = `
      <div class="st_head">
        <div class="st_title">My stickers</div>
        <div class="st_count">${items.length}/${limit}</div>
        <button class="st_add" onclick="open_sticker_add()" aria-label="Add stickers">${add_icon}</button>
      </div>
      <div class="st_grid" id="st-grid">
        ${list.length ? list.map(s => `<div class="st_cell" data-id="${s.id}"><img src="${s.data}" alt="">${s.fav ? '<span class="st_star">⭐</span>' : ''}</div>`).join('')
          : '<div class="st_empty">No stickers yet.<br>Tap the sticker button to create or import some.</div>'}
      </div>
      <div class="st_foot"><button onclick="toggle_sticker_tray()">ABC</button></div>`;
    bind_grid();
  }

  function bind_grid() {
    const grid = document.getElementById('st-grid');
    if (!grid) return;
    grid.addEventListener('pointerdown', e => {
      const cell = e.target.closest('.st_cell');
      if (!cell) return;
      pressed = false;
      press_timer = setTimeout(() => { pressed = true; open_cell_menu(Number(cell.dataset.id)); }, 450);
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(t => grid.addEventListener(t, () => clearTimeout(press_timer)));
    grid.addEventListener('contextmenu', e => e.preventDefault());
    grid.addEventListener('click', e => {
      const cell = e.target.closest('.st_cell');
      if (!cell || pressed) return;
      send_sticker(Number(cell.dataset.id));
    });
  }

  function send_sticker(id) {
    const item = items.find(s => s.id === id);
    if (!item) return;
    set_recent([id, ...get_recent().filter(x => x !== id)]);
    window.chat_send_sticker(item.data);
    render_tray();
  }

  async function ensure_loaded() {
    if (!loaded) await load_items();
    return loaded;
  }

  async function add_from_chat(src) {
    close_sheet();
    if (!(await ensure_loaded())) return;
    if (items.some(s => s.data === src)) { showToast('Already in your stickers'); return; }
    try {
      const blob = await (await fetch(src)).blob();
      const data = src.startsWith('data:image/webp') || src.startsWith('data:image/png') && src.length <= max_chars
        ? src : await blob_to_data(blob);
      if (!data) { showToast('That image is too large', true); return; }
      if (await save_data(data)) { render_tray(); showToast('Added to your stickers'); }
    } catch (e) { showToast('Could not add that sticker', true); }
  }

  window.add_chat_media_to_stickers = function add_chat_media_to_stickers(i) {
    add_from_chat(media_srcs[i]);
  };

  let media_srcs = [];
  let media_timer = null;
  let media_pressed = false;

  function open_media_menu(src, is_image) {
    media_srcs = [src];
    sheet(`
      <h3>${is_image ? 'Photo' : 'Sticker'}</h3>
      <button class="st_opt" onclick="add_chat_media_to_stickers(0)"><span class="st_ic">➕</span><span>Add to my stickers</span></button>
      ${is_image ? '<button class="st_opt" onclick="view_chat_image(0)"><span class="st_ic">🔍</span><span>View larger</span></button>' : ''}
      <button class="st_cancel" onclick="close_sticker_sheet()">Cancel</button>`);
  }

  window.view_chat_image = function view_chat_image(i) {
    const src = media_srcs[i];
    const el = sheet(`<img src="${src}" alt="" style="width:100%;max-height:75vh;object-fit:contain;border-radius:12px"><button class="st_cancel" onclick="close_sticker_sheet()">Close</button>`);
    return el;
  };

  function bind_chat_media() {
    const screen = document.getElementById('screen-chat');
    if (!screen) return;
    const target = e => e.target.closest('.chat-sticker, .chat-image');
    screen.addEventListener('pointerdown', e => {
      const el = target(e);
      if (!el) return;
      media_pressed = false;
      media_timer = setTimeout(() => { media_pressed = true; open_media_menu(el.src, el.classList.contains('chat-image')); }, 450);
    });
    ['pointerup', 'pointerleave', 'pointercancel', 'pointermove'].forEach(t => screen.addEventListener(t, () => clearTimeout(media_timer)));
    screen.addEventListener('contextmenu', e => { if (target(e)) e.preventDefault(); });
    screen.addEventListener('click', e => {
      const el = target(e);
      if (!el || media_pressed) return;
      if (el.classList.contains('chat-image')) { media_srcs = [el.src]; window.view_chat_image(0); }
    });
  }

  async function image_to_chat(blob) {
    let bmp;
    try { bmp = await createImageBitmap(blob); } catch (e) { showToast('Could not read that image', true); return; }
    let data = null;
    for (const px of [640, 480, 360]) {
      const sc = Math.min(1, px / Math.max(bmp.width, bmp.height));
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(bmp.width * sc));
      cv.height = Math.max(1, Math.round(bmp.height * sc));
      const c = cv.getContext('2d');
      c.fillStyle = '#fff';
      c.fillRect(0, 0, cv.width, cv.height);
      c.drawImage(bmp, 0, 0, cv.width, cv.height);
      const url = cv.toDataURL('image/jpeg', 0.72);
      if (url.length <= 135000) { data = url; break; }
    }
    if (!data) { showToast('That image is too large', true); return; }
    window.chat_send_image(data);
  }

  window.chat_pick_image = function chat_pick_image() {
    file_input(false, files => { if (files[0]) image_to_chat(files[0]); });
  };

  document.addEventListener('paste', e => {
    if (state.currentTab !== 'chat' || document.activeElement?.id !== 'chat-input') return;
    const file = [...(e.clipboardData?.items || [])].filter(i => i.type.startsWith('image/')).map(i => i.getAsFile())[0];
    if (!file) return;
    e.preventDefault();
    image_to_chat(file);
  });

  bind_chat_media();

  window.toggle_sticker_tray = function toggle_sticker_tray() {
    const el = tray_el();
    if (!el) return;
    const open = !el.classList.contains('open');
    el.classList.toggle('open', open);
    if (open) {
      render_tray();
      if (!loaded) load_items();
    }
    const list = document.getElementById('chat-message-list');
    if (list) list.scrollTop = list.scrollHeight;
  };

  function sheet(html) {
    close_sheet();
    const el = document.createElement('div');
    el.className = 'st_sheet';
    el.id = 'st-sheet';
    el.innerHTML = `<div class="st_panel">${html}</div>`;
    el.addEventListener('click', e => { if (e.target === el) close_sheet(); });
    document.body.appendChild(el);
    return el;
  }

  window.close_sticker_sheet = close_sheet;
  function close_sheet() {
    document.getElementById('st-sheet')?.remove();
  }

  function open_cell_menu(id) {
    const item = items.find(s => s.id === id);
    if (!item) return;
    sheet(`
      <h3>Sticker</h3>
      <button class="st_opt" onclick="toggle_sticker_fav(${id})"><span class="st_ic">⭐</span><span>${item.fav ? 'Remove favorite' : 'Favorite'}</span></button>
      <button class="st_opt" onclick="delete_sticker(${id})"><span class="st_ic">🗑️</span><span>Delete</span></button>
      <button class="st_cancel" onclick="close_sticker_sheet()">Cancel</button>`);
  }

  window.toggle_sticker_fav = async function toggle_sticker_fav(id) {
    const item = items.find(s => s.id === id);
    close_sheet();
    if (!item) return;
    const { error } = await client().from('my_stickers').update({ fav: !item.fav }).eq('id', id);
    if (error) { showToast('Could not update the sticker', true); return; }
    item.fav = !item.fav;
    render_tray();
  };

  window.delete_sticker = async function delete_sticker(id) {
    close_sheet();
    const { error } = await client().from('my_stickers').delete().eq('id', id);
    if (error) { showToast('Could not delete the sticker', true); return; }
    items = items.filter(s => s.id !== id);
    render_tray();
  };

  window.open_sticker_add = function open_sticker_add() {
    sheet(`
      <h3>Add stickers</h3>
      <button class="st_opt" onclick="sticker_pick_create()"><span class="st_ic">✨</span><span>Create sticker<small>Crop a photo, pick a shape, add an outline or caption</small></span></button>
      <button class="st_opt" onclick="sticker_pick_import()"><span class="st_ic">📥</span><span>Import images<small>Pick many at once from Photos or Files</small></span></button>
      <div>
        <div style="font-size:13px;color:rgba(255,255,255,0.65);margin:2px 0 6px">Paste a copied image or cutout</div>
        <input class="st_paste" id="st-paste" placeholder="Touch and hold here, then tap Paste" autocomplete="off" />
      </div>
      <button class="st_cancel" onclick="close_sticker_sheet()">Cancel</button>`);
    const box = document.getElementById('st-paste');
    box.addEventListener('paste', on_paste);
    box.addEventListener('keydown', e => { if (!(e.metaKey || e.ctrlKey)) e.preventDefault(); });
  };

  function file_input(multiple, on_files) {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.multiple = multiple;
    input.style.display = 'none';
    input.onchange = () => { const files = [...input.files]; input.remove(); on_files(files); };
    document.body.appendChild(input);
    input.click();
  }

  window.sticker_pick_import = function sticker_pick_import() {
    file_input(true, async files => { close_sheet(); await import_blobs(files); });
  };

  window.sticker_pick_create = function sticker_pick_create() {
    file_input(false, async files => {
      if (!files[0]) return;
      try { editor.img = await createImageBitmap(files[0]); } catch (e) { showToast('Could not read that image', true); return; }
      open_editor();
    });
  };

  function on_paste(e) {
    const files = [...(e.clipboardData?.items || [])].filter(i => i.type.startsWith('image/')).map(i => i.getAsFile());
    if (!files.length) return;
    e.preventDefault();
    close_sheet();
    import_blobs(files);
  }

  async function encode(canvas_fn) {
    for (const px of size_steps) {
      const cv = canvas_fn(px);
      let url = cv.toDataURL('image/webp', 0.85);
      if (!url.startsWith('data:image/webp')) url = cv.toDataURL('image/png');
      if (url.length <= max_chars) return url;
    }
    return null;
  }

  async function blob_to_data(blob) {
    const bmp = await createImageBitmap(blob);
    return encode(px => {
      const sc = Math.min(1, px / Math.max(bmp.width, bmp.height));
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(bmp.width * sc));
      cv.height = Math.max(1, Math.round(bmp.height * sc));
      cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
      return cv;
    });
  }

  async function save_data(data) {
    if (items.length >= limit) { showToast('Sticker limit reached (' + limit + ')', true); return false; }
    const { data: row, error } = await client().from('my_stickers').insert({ data }).select('id, data, fav').single();
    if (error) { showToast(/sticker_limit/.test(error.message || '') ? 'Sticker limit reached (' + limit + ')' : 'Could not save the sticker', true); return false; }
    items.unshift(row);
    return true;
  }

  async function import_blobs(files) {
    let added = 0;
    for (const f of files) {
      try {
        const data = await blob_to_data(f);
        if (!data) { showToast('One image was too large', true); continue; }
        if (!(await save_data(data))) break;
        added += 1;
      } catch (e) { showToast('Could not read one image', true); }
    }
    render_tray();
    if (added) showToast(added + ' sticker' + (added > 1 ? 's' : '') + ' added');
  }

  function shape_path(c, s, pad) {
    const w = s - pad * 2;
    c.beginPath();
    if (editor.shape === 'circle') c.arc(s / 2, s / 2, w / 2, 0, Math.PI * 2);
    else if (editor.shape === 'rounded') c.roundRect(pad, pad, w, w, w * 0.2);
    else if (editor.shape === 'square') c.rect(pad, pad, w, w);
    else c.rect(0, 0, s, s);
  }

  function render_editor(c, s) {
    c.clearRect(0, 0, s, s);
    const img = editor.img;
    if (!img) return;
    const whole = editor.shape === 'orig';
    const pad = whole ? 0 : s * 0.04;
    const box = whole ? s : s - pad * 2;
    const base = whole ? Math.min(s / img.width, s / img.height) : Math.max(box / img.width, box / img.height);
    const sc = base * editor.zoom;
    const w = img.width * sc;
    const h = img.height * sc;
    const x = (s - w) / 2 + editor.ox * s / 256;
    const y = (s - h) / 2 + editor.oy * s / 256;
    c.save();
    if (!whole) { shape_path(c, s, pad); c.clip(); }
    c.drawImage(img, x, y, w, h);
    c.restore();
    if (editor.outline && !whole) {
      shape_path(c, s, pad);
      c.lineWidth = s * 0.03;
      c.strokeStyle = '#fff';
      c.stroke();
    }
    const text = (document.getElementById('st-cap')?.value || '').trim();
    if (text) {
      c.font = `800 ${s * 0.12}px Helvetica, Arial, sans-serif`;
      c.textAlign = 'center';
      c.lineJoin = 'round';
      c.lineWidth = s * 0.03;
      c.strokeStyle = '#000';
      c.fillStyle = '#fff';
      c.strokeText(text, s / 2, s * 0.93);
      c.fillText(text, s / 2, s * 0.93);
    }
  }

  function paint() {
    const cv = document.getElementById('st-cv');
    if (cv) render_editor(cv.getContext('2d'), 256);
  }

  function open_editor() {
    editor.shape = 'rounded'; editor.outline = true; editor.zoom = 1; editor.ox = 0; editor.oy = 0; editor.drag = null;
    sheet(`
      <div class="st_ed">
        <h3>Create sticker</h3>
        <canvas id="st-cv" class="st_cv" width="256" height="256"></canvas>
        <input type="range" id="st-zoom" min="1" max="4" step="0.01" value="1" aria-label="Zoom" />
        <div class="st_row" id="st-shapes">
          <button class="st_chip on" data-s="rounded">Rounded</button><button class="st_chip" data-s="square">Square</button>
          <button class="st_chip" data-s="circle">Circle</button><button class="st_chip" data-s="orig">Whole image</button>
        </div>
        <div class="st_row"><button class="st_chip on" id="st-outline">White outline</button></div>
        <input type="text" id="st-cap" maxlength="24" placeholder="Caption (optional)" />
        <button class="st_primary" id="st-save">Add sticker</button>
        <button class="st_cancel" onclick="close_sticker_sheet()">Cancel</button>
      </div>`);
    const cv = document.getElementById('st-cv');
    cv.addEventListener('pointerdown', e => { editor.drag = { x: e.clientX, y: e.clientY, ox: editor.ox, oy: editor.oy }; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener('pointermove', e => {
      if (!editor.drag) return;
      editor.ox = editor.drag.ox + (e.clientX - editor.drag.x);
      editor.oy = editor.drag.oy + (e.clientY - editor.drag.y);
      paint();
    });
    ['pointerup', 'pointercancel'].forEach(t => cv.addEventListener(t, () => { editor.drag = null; }));
    document.getElementById('st-zoom').oninput = e => { editor.zoom = Number(e.target.value); paint(); };
    document.getElementById('st-cap').oninput = paint;
    document.getElementById('st-shapes').onclick = e => {
      const b = e.target.closest('[data-s]');
      if (!b) return;
      editor.shape = b.dataset.s;
      document.querySelectorAll('#st-shapes .st_chip').forEach(x => x.classList.toggle('on', x === b));
      paint();
    };
    document.getElementById('st-outline').onclick = e => {
      editor.outline = !editor.outline;
      e.currentTarget.classList.toggle('on', editor.outline);
      paint();
    };
    document.getElementById('st-save').onclick = async () => {
      const data = await encode(px => {
        const out = document.createElement('canvas');
        out.width = out.height = px;
        render_editor(out.getContext('2d'), px);
        return out;
      });
      if (!data) { showToast('That sticker is too large', true); return; }
      if (await save_data(data)) { close_sheet(); render_tray(); showToast('Sticker created'); }
    };
    paint();
  }
})();
