window.QUEEN_PHOTOS = {'aggydune':1,'appleaday':1,'beaeffay':1,'edamame':1,'fabi':1,'juliej':1,'lisajalopy':1,'orushasanmiguel':1,'queenonya':1,'safarikelli':1,'tammyfaycarrington':1,'thegirlnamedjack':1,'trudytective':1,'vanityunfair':1};

function queen_photo_url(name) {
  const slug = String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return window.QUEEN_PHOTOS[slug] ? `headshots/${slug}.webp` : null;
}

function dot_bg(q, color) {
  const base = color || (q && q.color) || '#FF1493';
  const url = queen_photo_url(q && q.name);
  return url ? `background:url(${url}) center/cover, ${base};color:transparent;text-shadow:none` : `background:${base}`;
}
