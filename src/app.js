const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ic = (n) => `<svg><use href="#i-${n}"/></svg>`;
const COLORS = ['#7b6cf6', '#a46cf6', '#f56cc4', '#ff5f7e', '#f5a524', '#f5d424', '#45d860', '#24c9a5', '#36b4f5', '#5a7cf6'];

let S = { profiles: [], lists: [], settings: {} };
let view = 'all';
let query = '';

// ---------- comunicación con el proceso principal ----------
async function call(ch, ...args) {
  try {
    return await api.call(ch, ...args);
  } catch (e) {
    toast(String(e.message).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), 'err');
    throw e;
  }
}
async function load() { S = await api.call('state'); render(); }
api.on('running', (ids) => {
  const on = new Set(ids);
  S.profiles.forEach((p) => (p.running = on.has(p.id)));
  render();
});
api.on('progress', (msg) => {
  const el = $('#progress');
  el.hidden = !msg;
  $('span', el).textContent = msg;
  if (!el.querySelector('.spinner')) el.prepend(Object.assign(document.createElement('div'), { className: 'spinner' }));
});

function toast(msg, kind = 'ok') {
  const t = document.createElement('div');
  t.className = 'toast ' + kind;
  t.innerHTML = (kind === 'ok' ? ic('check') : '') + esc(msg);
  $('#toasts').append(t);
  setTimeout(() => t.remove(), 3200);
}

// ---------- utilidades ----------
const initials = (p) => (p.name || '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
const avatar = (p, url = p.avatarUrl) =>
  `<div class="avatar" style="--c:${esc(p.color)}"><div class="hx">${url ? `<img src="${esc(url)}" alt="">` : esc(initials(p))}</div>${p.running ? '<i class="live"></i>' : ''}</div>`;
const rtf = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });
function ago(t) {
  if (!t) return 'Nunca abierto';
  const s = (t - Date.now()) / 1000;
  for (const [u, n] of [['year', 31536e3], ['month', 2592e3], ['day', 86400], ['hour', 3600], ['minute', 60]])
    if (Math.abs(s) >= n) return 'Usado ' + rtf.format(Math.round(s / n), u);
  return 'Usado hace un momento';
}
const listName = (id) => S.lists.find((l) => l.id === id)?.name;
const manual = () => S.settings.sort === 'manual' && !query;

function visible() {
  let ps = S.profiles.slice();
  if (view === 'fav') ps = ps.filter((p) => p.favorite);
  else if (view !== 'all' && view !== 'settings') ps = ps.filter((p) => p.listId === view);
  if (query) {
    const q = query.toLowerCase();
    ps = ps.filter((p) => [p.name, p.username, p.email].some((v) => (v || '').toLowerCase().includes(q)));
  }
  const by = {
    manual: (a, b) => a.order - b.order,
    alpha: (a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }),
    created: (a, b) => b.createdAt - a.createdAt,
    lastUsed: (a, b) => (b.lastUsed || 0) - (a.lastUsed || 0),
  }[S.settings.sort] || ((a, b) => a.order - b.order);
  return ps.sort(by);
}

// ---------- generadores ----------
const FIRST = ['lucas', 'mateo', 'sofia', 'valentina', 'diego', 'camila', 'santiago', 'isabella', 'martin', 'lucia', 'daniel', 'emma', 'pablo', 'sara', 'alex', 'nico', 'andres', 'paula', 'hugo', 'elena', 'leo', 'julia', 'adrian', 'marta', 'ivan', 'carla', 'bruno', 'noa', 'gael', 'aitana', 'samuel', 'valeria', 'tomas', 'renata', 'emilio', 'ximena'];
const LAST = ['garcia', 'lopez', 'martinez', 'sanchez', 'perez', 'gomez', 'ruiz', 'diaz', 'moreno', 'alvarez', 'romero', 'navarro', 'torres', 'ramos', 'vargas', 'castro', 'ortiz', 'rubio', 'molina', 'delgado', 'herrera', 'medina', 'aguilar', 'rojas'];
const WORDS = ['night', 'pixel', 'shadow', 'frost', 'nova', 'lunar', 'ember', 'echo', 'storm', 'neon', 'cosmic', 'silent', 'swift', 'crimson', 'void', 'blaze', 'zen', 'drift', 'orbit', 'ghost', 'mystic', 'solar', 'velvet', 'atomic'];
const BEASTS = ['fox', 'wolf', 'owl', 'raven', 'tiger', 'panda', 'hawk', 'lynx', 'koala', 'otter', 'falcon', 'bear', 'cat', 'shark', 'dragon', 'viper', 'moth', 'crow'];
const rint = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
const pick = (a) => a[rint(a.length)];
function genUsername() { // formato válido en Discord: minúsculas, números, _ y . (2-32)
  const f = pick(FIRST), l = pick(LAST), w = pick(WORDS), b = pick(BEASTS), n = () => String(rint(90) + 10);
  return pick([
    () => f + '.' + l + n(), () => f + l.slice(0, 3) + n(), () => w + b + rint(1000),
    () => f + '_' + w, () => w + '.' + b, () => f + n() + '_' + b, () => 'its' + f + rint(100),
  ])().slice(0, 32);
}
function genEmail(username) {
  const base = (username || pick(FIRST) + '.' + pick(LAST)).toLowerCase().replace(/[^a-z0-9.]+/g, '.').replace(/\.{2,}/g, '.').replace(/^\.|\.$/g, '');
  return `${base}${rint(900) + 100}@${pick(['gmail.com', 'gmail.com', 'outlook.com', 'hotmail.com', 'proton.me'])}`;
}
function genPassword(len = 16) {
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789', '!@#$%&*?-_'];
  const chars = sets.map(pick).concat(Array.from({ length: len - sets.length }, () => pick(pick(sets))));
  for (let i = chars.length - 1; i > 0; i--) { const j = rint(i + 1); [chars[i], chars[j]] = [chars[j], chars[i]]; }
  return chars.join('');
}

// ---------- render ----------
function render() {
  renderNav();
  const open = S.profiles.filter((p) => p.running).length;
  $('#count-profiles').textContent = `${S.profiles.length} ${S.profiles.length === 1 ? 'perfil' : 'perfiles'}`;
  const co = $('#count-open');
  co.innerHTML = `<i class="dot"></i>${open} ${open === 1 ? 'abierto' : 'abiertos'}`;
  co.classList.toggle('on', open > 0);

  const settings = view === 'settings';
  $('#toolbar').style.display = settings ? 'none' : '';
  $('.hero-actions').style.display = settings ? 'none' : '';
  const title = settings ? 'Configuración' : view === 'all' ? 'Tus <span>navegadores</span>' : view === 'fav' ? 'Tus <span>favoritos</span>' : `<span>${esc(listName(view))}</span>`;
  $('#title').innerHTML = settings ? 'Tu <span>configuración</span>' : title;
  $('#openAllLabel').textContent = view === 'all' ? 'Abrir todos' : 'Abrir esta lista';
  $('#sort').value = S.settings.sort;
  $('#viewSeg').className = 'seg is-' + S.settings.view;
  $('#viewSeg').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.layout === S.settings.view));

  if (settings) return renderSettings();
  const ps = visible();
  const c = $('#content');
  if (!ps.length) {
    const fresh = !S.profiles.length;
    c.innerHTML = `<div class="empty"><div class="orb"><i class="hexmark"></i></div>
      <h2>${fresh ? 'Crea tu primer navegador' : query ? 'Sin resultados' : 'Nada por aquí'}</h2>
      <p>${fresh ? 'Cada perfil es un Chromium independiente con sus propias cookies, sesiones, historial y contraseñas.' : query ? 'Prueba con otro nombre, usuario o correo.' : 'Mueve perfiles a esta vista desde su menú de opciones.'}</p>
      ${fresh || !query ? `<button class="btn primary" data-act="create">${ic('plus')}Crear perfil</button>` : ''}</div>`;
    return;
  }
  const grid = S.settings.view === 'grid';
  c.innerHTML = `<div class="${grid ? 'grid' : 'rows'} ${manual() ? '' : 'manual-off'}">${ps.map((p, i) => (grid ? card(p, i) : row(p, i))).join('')}</div>`;
}

function launchBtn(p, sm) {
  return p.running
    ? `<button class="btn green ${sm ? 'sm' : ''}" data-act="close" data-id="${p.id}">${ic('stop')}Cerrar</button>`
    : `<button class="btn primary ${sm ? 'sm' : ''}" data-act="launch" data-id="${p.id}">${ic('play')}Launch</button>`;
}

function row(p, i) {
  const ln = view === 'all' || view === 'fav' ? listName(p.listId) : null;
  return `<div class="row ${p.running ? 'on' : ''}" ${p.running ? 'title="Clic para traer este navegador al frente"' : ''} draggable="${manual()}" data-id="${p.id}" style="--c:${esc(p.color)};animation-delay:${Math.min(i, 12) * 25}ms">
    <span class="grip">${ic('grip')}</span>
    ${avatar(p)}
    <div class="who"><b><span class="nm">${esc(p.name)}</span>${ln ? `<span class="tag">${esc(ln)}</span>` : ''}</b><small>${p.username ? '@' + esc(p.username) : '—'}</small></div>
    <span class="mail">${esc(p.email) || '<span style="color:var(--dim)">Sin correo</span>'}</span>
    <div class="status ${p.running ? 'on' : ''}"><span class="s"><i></i>${p.running ? 'Abierto' : 'Cerrado'}</span><small>${ago(p.lastUsed)}</small></div>
    <div class="actions">
      <button class="icon-btn sm ${p.favorite ? 'fav' : ''}" data-act="fav" data-id="${p.id}" title="Favorito">${ic('star')}</button>
      <button class="icon-btn sm" data-act="info" data-id="${p.id}" title="Más información">${ic('info')}</button>
      <button class="icon-btn sm" data-act="quickclip" data-id="${p.id}" title="Enviar cuenta al celular (QuickClip)">${ic('phone')}</button>
      <button class="icon-btn sm" data-act="edit" data-id="${p.id}" title="Editar">${ic('edit')}</button>
      <button class="icon-btn sm" data-act="menu" data-id="${p.id}" title="Opciones">${ic('more')}</button>
      ${launchBtn(p, true)}
      <button class="icon-btn sm del" data-act="delete" data-id="${p.id}" title="Eliminar">${ic('trash')}</button>
    </div></div>`;
}

function card(p, i) {
  return `<div class="card ${p.running ? 'on' : ''}" ${p.running ? 'title="Clic para traer este navegador al frente"' : ''} draggable="${manual()}" data-id="${p.id}" style="--c:${esc(p.color)};animation-delay:${Math.min(i, 16) * 25}ms">
    <div class="corner l"><button class="icon-btn ${p.favorite ? 'fav' : ''}" data-act="fav" data-id="${p.id}" title="Favorito">${ic('star')}</button><button class="icon-btn" data-act="quickclip" data-id="${p.id}" title="Enviar cuenta al celular (QuickClip)">${ic('phone')}</button></div>
    <div class="corner r"><button class="icon-btn" data-act="edit" data-id="${p.id}" title="Editar">${ic('edit')}</button><button class="icon-btn" data-act="menu" data-id="${p.id}" title="Opciones">${ic('more')}</button></div>
    ${avatar(p)}
    <b>${esc(p.name)}</b>
    <div class="u">${p.username ? '@' + esc(p.username) : ''}</div>
    <div class="m">${esc(p.email)}</div>
    <span class="chip"><i></i>${p.running ? 'Abierto' : ago(p.lastUsed)}</span>
    ${launchBtn(p)}
  </div>`;
}

function renderNav() {
  const cnt = (f) => S.profiles.filter(f).length;
  const item = (id, icon, label, n, extra = '') =>
    `<div role="button" tabindex="0" class="nav-item ${view === id ? 'on' : ''}" data-view="${id}" ${extra}>${icon}<span>${esc(label)}</span><i class="n">${n}</i>${
      extra ? `<span class="ops"><button data-act="renameList" data-id="${id}" title="Renombrar">${ic('edit')}</button><button data-act="deleteList" data-id="${id}" title="Eliminar lista">${ic('trash')}</button></span>` : ''}</div>`;
  $('#nav').innerHTML =
    item('all', ic('users'), 'Todas las cuentas', S.profiles.length) +
    item('fav', ic('star'), 'Favoritos', cnt((p) => p.favorite)) +
    `<div class="nav-label">Listas<button data-act="newList" title="Nueva lista">${ic('plus')}</button></div>` +
    (S.lists.map((l) => item(l.id, '<i class="list-dot"></i>', l.name, cnt((p) => p.listId === l.id), 'data-list="1"')).join('') ||
      '<p class="hint" style="padding:0 12px">Crea listas como Discord, Gmail o Trabajo y arrastra perfiles encima.</p>');
  $('#nav-settings').classList.toggle('on', view === 'settings');
}

function renderSettings() {
  const s = S.settings;
  const sw = (key, label, sub) => `<label class="toggle"><div><span>${label}</span><small>${sub}</small></div><span class="switch"><input type="checkbox" data-set="${key}" ${s[key] ? 'checked' : ''}><i></i></span></label>`;
  $('#content').innerHTML = `<div class="settings">
    <div class="panel"><h3>${ic('hex')}Navegador Chromium</h3>
      <p>Ejecutable que se abre para cada perfil. Funciona con Chromium, Chrome, Edge o Brave.</p>
      <div class="path">${esc(s.chromiumPath) || 'No configurado'}</div>
      <div class="btns"><button class="btn ghost sm" data-act="detect">Detectar automáticamente</button>
      <button class="btn ghost sm" data-act="browse">Localizar…</button>
      <button class="btn primary sm" data-act="download">${ic('download')}Descargar Chromium</button></div></div>
    <div class="panel"><h3>${ic('folder')}Carpeta de perfiles</h3>
      <p>Aquí se crean los nuevos perfiles (Profile_001, Profile_002…). Los existentes se quedan donde están.</p>
      <div class="path">${esc(s.profilesRoot)}</div>
      <div class="btns"><button class="btn ghost sm" data-act="pickRoot">Cambiar carpeta…</button><button class="btn ghost sm" data-act="dataDir">Abrir datos del launcher</button></div></div>
    <div class="panel"><h3>${ic('play')}Apertura simultánea</h3>
      <p>Al usar «Abrir todos» se abren uno tras otro con esta pausa para no saturar el equipo.</p>
      <label class="num"><span>Pausa entre aperturas (ms)</span><input type="number" min="0" step="100" data-num="launchDelay" value="${s.launchDelay}"></label>
      <label class="num"><span>Máximo de navegadores abiertos (0 = sin límite)</span><input type="number" min="0" data-num="maxOpen" value="${s.maxOpen}"></label></div>
    <div class="panel"><h3>${ic('gear')}Comportamiento</h3>
      ${sw('minimizeOnLaunch', 'Minimizar al abrir Chromium', 'El launcher se minimiza al pulsar Launch')}
      ${sw('startWithWindows', 'Iniciar con Windows', 'Abre el launcher al iniciar sesión (solo versión instalada)')}</div>
    <div class="panel"><h3>${ic('key')}Contraseña para todos</h3>
      <p>Se pone sola en cada perfil nuevo que crees sin contraseña propia. Va cifrada en este PC y es solo de referencia: nunca se escribe en páginas web.</p>
      <div class="gen"><input class="input" id="commonPw" type="password" placeholder="${s.hasCommonPassword ? '•••••••• (guardada)' : 'Escribe o genera una contraseña'}" autocomplete="off">
        <button type="button" data-gen="eyeCommon" title="Mostrar">${ic('eye')}</button><button type="button" data-gen="diceCommon" title="Generar contraseña segura">${ic('dice')}</button></div>
      <div class="btns"><button class="btn primary sm" data-act="saveCommonPw">Guardar</button>
        ${s.hasCommonPassword ? `<button class="btn ghost sm" data-act="applyCommonPw">Aplicar a todos los perfiles (${S.profiles.length})</button><button class="btn ghost sm" data-act="clearCommonPw">Quitar</button>` : ''}</div></div>
    <div class="panel"><h3>${ic('download')}Copias de seguridad</h3>
      <p>Guarda en un .zip los perfiles (cookies, sesiones, contraseñas del navegador), fotos y listas. Se excluyen las cachés. Cierra los navegadores antes.</p>
      <div class="btns"><button class="btn primary sm" data-act="backup">Crear copia</button><button class="btn ghost sm" data-act="restore">Restaurar desde copia…</button></div></div>
  </div>`;
}

// ---------- modales ----------
function modal(html, cls = '') {
  const root = $('#modal-root');
  root.innerHTML = `<div class="backdrop"><div class="modal ${cls}">${html}</div></div>`;
  const bd = root.firstChild;
  bd.addEventListener('mousedown', (e) => { if (e.target === bd) closeModal(); });
  return bd;
}
const closeModal = () => ($('#modal-root').innerHTML = '');

function confirmBox({ title, text, ok = 'Eliminar', danger = true, check }) {
  return new Promise((resolve) => {
    const m = modal(`<div class="modal-head"><h2>${esc(title)}</h2><p>${esc(text)}</p></div>
      ${check ? `<div class="modal-body"><label class="check"><input type="checkbox" id="cb" checked>${esc(check)}</label></div>` : '<div style="height:20px"></div>'}
      <div class="modal-foot"><button class="btn ghost" id="no">Cancelar</button><button class="btn ${danger ? 'danger' : 'primary'}" id="yes">${esc(ok)}</button></div>`, 'sm');
    $('#no', m).onclick = () => { closeModal(); resolve(null); };
    $('#yes', m).onclick = () => { const v = { checked: $('#cb', m)?.checked }; closeModal(); resolve(v); };
  });
}

function promptBox(title, value = '', ok = 'Guardar') {
  return new Promise((resolve) => {
    const m = modal(`<div class="modal-head"><h2>${esc(title)}</h2></div>
      <div class="modal-body"><input class="input" id="pv" value="${esc(value)}" placeholder="Nombre"></div>
      <div class="modal-foot"><button class="btn ghost" id="no">Cancelar</button><button class="btn primary" id="yes">${esc(ok)}</button></div>`, 'sm');
    const inp = $('#pv', m);
    inp.focus(); inp.select();
    const done = (v) => { closeModal(); resolve(v); };
    $('#no', m).onclick = () => done(null);
    $('#yes', m).onclick = () => done(inp.value.trim() || null);
    inp.onkeydown = (e) => e.key === 'Enter' && done(inp.value.trim() || null);
  });
}

function profileForm(p) {
  const isNew = !p;
  const d = p || { name: '', username: '', email: '', description: '', color: COLORS[S.profiles.length % COLORS.length], startUrl: '', listId: view !== 'all' && view !== 'fav' && view !== 'settings' ? view : null };
  let avatarSource = null, previewUrl = d.avatarUrl, color = d.color;
  const m = modal(`<div class="modal-head">
      <button class="icon-btn sm x" data-x>${ic('x')}</button>
      <div class="pick-avatar" id="pick" title="Elegir foto">${avatar({ ...d, running: false })}<span class="badge">${ic('image')}</span></div>
      <h2>${isNew ? 'Crear perfil' : 'Editar perfil'}</h2>
      <p>${isNew ? 'Se creará un Chromium independiente con su propia carpeta de datos.' : esc(d.folder)}</p></div>
    <form class="modal-body" id="f" autocomplete="off">
      <div class="form-grid">
        <label class="field full"><span>Nombre del perfil *</span><input name="name" value="${esc(d.name)}" required maxlength="80" placeholder="Ej. Discord principal"></label>
        <label class="field"><span>Nombre de usuario</span><div class="gen"><input name="username" value="${esc(d.username)}" maxlength="32" placeholder="usuario"><button type="button" data-gen="username" title="Generar usuario">${ic('dice')}</button></div></label>
        <label class="field"><span>Correo electrónico</span><div class="gen"><input name="email" type="email" value="${esc(d.email)}" maxlength="120" placeholder="correo@ejemplo.com"><button type="button" data-gen="email" title="Generar correo">${ic('dice')}</button></div></label>
        <label class="field"><span>Contraseña (opcional, cifrada)</span><div class="gen"><input name="password" type="password" placeholder="${d.hasPassword ? '•••••• (vacío = conservar)' : S.settings.hasCommonPassword ? 'Vacío = contraseña común' : 'Solo como referencia'}"><button type="button" data-gen="eye" title="Mostrar u ocultar">${ic('eye')}</button><button type="button" data-gen="password" title="Generar contraseña segura">${ic('dice')}</button></div></label>
        <label class="field"><span>Lista</span><select name="listId"><option value="">Sin lista</option>${S.lists.map((l) => `<option value="${l.id}" ${l.id === d.listId ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select></label>
        <label class="field full"><span>Páginas de inicio (una por línea, cada una en su pestaña)</span><textarea name="startUrl" class="urls" placeholder="https://discord.com/app&#10;https://mail.google.com">${esc(d.startUrl)}</textarea></label>
        <label class="field full"><span>Descripción</span><textarea name="description" maxlength="500">${esc(d.description)}</textarea></label>
        <div class="field full"><span>Color identificador</span><div class="swatches" id="sw">${COLORS.map((c) => `<button type="button" style="--sw:${c}" data-c="${c}"></button>`).join('')}<input type="color" value="${esc(color)}" id="cc" title="Color personalizado"></div></div>
      </div>
      <p class="hint">El dado genera un usuario, un correo o una contraseña. El correo generado es solo una sugerencia: tienes que crearlo tú. El correo y el usuario son solo para organizarte: nunca se usan para iniciar sesión automáticamente.${!isNew && d.hasPassword ? ' Deja la contraseña vacía para conservar la actual.' : ''}</p>
    </form>
    <div class="modal-foot">${!isNew && d.hasPassword ? '<button class="btn ghost" id="clearPw" style="margin-right:auto">Quitar contraseña</button>' : ''}<button class="btn ghost" data-x>Cancelar</button><button class="btn primary" id="save">${isNew ? ic('plus') + 'Crear perfil' : 'Guardar cambios'}</button></div>`);
  let clearPw = false;
  const f = $('#f', m);
  const refreshAvatar = () => {
    $('#pick .avatar', m).outerHTML = avatar({ ...d, name: f.name.value || d.name, color, running: false }, previewUrl);
    m.querySelectorAll('#sw button').forEach((b) => b.classList.toggle('on', b.dataset.c === color));
  };
  refreshAvatar();
  m.querySelectorAll('[data-x]').forEach((b) => (b.onclick = closeModal));
  $('#pick', m).onclick = async () => {
    const r = await call('pick:image');
    if (r) { avatarSource = r.path; previewUrl = r.url; refreshAvatar(); }
  };
  $('#sw', m).onclick = (e) => { if (e.target.dataset.c) { color = e.target.dataset.c; $('#cc', m).value = color; refreshAvatar(); } };
  $('#cc', m).oninput = (e) => { color = e.target.value; refreshAvatar(); };
  f.name.oninput = refreshAvatar;
  f.onclick = (e) => {
    const g = e.target.closest('[data-gen]')?.dataset.gen;
    if (!g) return;
    if (g === 'eye') return void (f.password.type = f.password.type === 'password' ? 'text' : 'password');
    if (g === 'username') f.username.value = genUsername();
    if (g === 'email') f.email.value = genEmail(f.username.value);
    if (g === 'password') { f.password.value = genPassword(); f.password.type = 'text'; clearPw = false; }
    f[g].dispatchEvent(new Event('input'));
  };
  if ($('#clearPw', m)) $('#clearPw', m).onclick = (e) => { clearPw = true; e.target.textContent = 'Se quitará al guardar'; e.target.disabled = true; };
  f.onsubmit = (e) => { e.preventDefault(); $('#save', m).click(); };
  $('#save', m).onclick = async () => {
    if (!f.reportValidity()) return;
    const data = Object.fromEntries(new FormData(f));
    data.listId = data.listId || null;
    data.color = color;
    if (avatarSource) data.avatarSource = avatarSource;
    if (clearPw) data.password = '';
    else if (!data.password) delete data.password;
    $('#save', m).disabled = true;
    try {
      if (isNew) await call('profile:create', data); else await call('profile:update', d.id, data);
      closeModal();
      toast(isNew ? `Perfil «${data.name}» creado` : 'Cambios guardados');
      api.on('updating', (u) => {
  const el = $('#updating');
  if (u.step === 'fail') { el.hidden = true; return toast('No se pudo actualizar: ' + u.error, 'err'); }
  el.hidden = false;
  $('#updBar').style.width = (u.step === 'install' ? 100 : u.pct) + '%';
  $('#updText').textContent = u.step === 'install' ? `Instalando la versión ${u.version}…` : `Descargando la versión ${u.version}… ${u.pct}%`;
});
api.call('app:version').then((v) => ($('#version').textContent = 'v' + v));
load();
    } catch { $('#save', m).disabled = false; }
  };
  // perfil nuevo: la contraseña común ya aparece puesta (se puede cambiar o ver con el ojo)
  if (isNew && S.settings.hasCommonPassword) call('password:revealCommon').then((v) => { if (!f.password.value) f.password.value = v; });
  f.name.focus();
}

// Tipo de cuenta para QuickClip: el celular la guarda en el grupo de ese nombre.
const ACCOUNT_TYPES = [['discord', 'Discord', '#5865f2'], ['google', 'Google / Gmail', '#ea4335'], ['steam', 'Steam', '#66c0f4'],
  ['epic', 'Epic Games', '#a0a0b8'], ['riot', 'Riot', '#ff4655'], ['roblox', 'Roblox', '#e2e2e2'], ['microsoft', 'Microsoft', '#00a4ef'], ['tiktok', 'TikTok', '#fe2c55']];
function guessType(p) {
  if (p.accountType) return p.accountType;
  const u = `${p.startUrl} ${p.email}`.toLowerCase();
  const hit = [['discord', 'discord'], ['google', 'google|gmail|youtube'], ['steam', 'steam'], ['epic', 'epicgames'], ['riot', 'riotgames|leagueoflegends|valorant'],
    ['roblox', 'roblox'], ['microsoft', 'outlook|hotmail|live\\.com|microsoft|xbox'], ['tiktok', 'tiktok']].find(([, re]) => new RegExp(re).test(u));
  return hit ? hit[0] : localStorage.lastAccountType || 'discord';
}
function pickAccountType(p) {
  return new Promise((resolve) => {
    const cur = guessType(p);
    const known = ACCOUNT_TYPES.some(([t]) => t === cur);
    const m = modal(`<div class="modal-head"><button class="icon-btn sm x" data-x>${ic('x')}</button><h2>Enviar a tu celular</h2>
        <p>«${esc(p.name)}» se guardará en QuickClip, en el grupo de cuentas que elijas.</p></div>
      <div class="modal-body"><div class="types">${ACCOUNT_TYPES.map(([t, label, c]) =>
        `<button type="button" data-t="${t}" class="${t === cur ? 'on' : ''}" style="--tc:${c}"><i></i>${label}</button>`).join('')}
        <button type="button" data-t="" class="${known ? '' : 'on'}" style="--tc:#b8afff"><i></i>Otra…</button></div>
        <input class="input" id="otherType" placeholder="Nombre de la app (ej. Instagram)" value="${known ? '' : esc(cur)}" ${known ? 'hidden' : ''} maxlength="40"></div>
      <div class="modal-foot"><button class="btn ghost" data-x>Cancelar</button><button class="btn primary" id="sendOk">${ic('phone')}Enviar cuenta</button></div>`, 'sm');
    let sel = known ? cur : '';
    const done = (v) => { closeModal(); resolve(v); };
    m.querySelectorAll('[data-x]').forEach((b) => (b.onclick = () => done(null)));
    $('.types', m).onclick = (e) => {
      const b = e.target.closest('[data-t]');
      if (!b) return;
      sel = b.dataset.t;
      m.querySelectorAll('.types button').forEach((x) => x.classList.toggle('on', x === b));
      $('#otherType', m).hidden = sel !== '';
      if (sel === '') $('#otherType', m).focus();
    };
    $('#sendOk', m).onclick = () => {
      const t = (sel || $('#otherType', m).value).trim().toLowerCase();
      if (!t) return $('#otherType', m).focus();
      localStorage.lastAccountType = t;
      done(t);
    };
  });
}

function infoBox(p) {
  const fmt = (t) => (t ? new Date(t).toLocaleString('es') : '—');
  const m = modal(`<div class="modal-head"><button class="icon-btn sm x" data-x>${ic('x')}</button><div class="pick-avatar">${avatar(p)}</div>
      <h2>${esc(p.name)}</h2><p>${p.username ? '@' + esc(p.username) : ''}${p.email ? ' · ' + esc(p.email) : ''}</p></div>
    <div class="modal-body"><dl class="kv">
      <dt>Estado</dt><dd>${p.running ? '<span style="color:var(--green)">● Abierto</span>' : 'Cerrado'}</dd>
      <dt>Lista</dt><dd>${esc(listName(p.listId)) || 'Sin lista'}</dd>
      <dt>Páginas de inicio</dt><dd>${p.startUrl ? p.startUrl.split(/[\s,]+/).filter(Boolean).map(esc).join('<br>') : 'Nueva pestaña'}</dd>
      <dt>Descripción</dt><dd>${esc(p.description) || '—'}</dd>
      <dt>Contraseña</dt><dd>${p.hasPassword ? '<span id="pw">••••••••</span> <button class="btn ghost sm" id="reveal" style="height:28px;padding:0 10px;margin-left:6px">' + ic('eye') + 'Mostrar</button>' : '—'}</dd>
      <dt>Creado</dt><dd>${fmt(p.createdAt)}</dd>
      <dt>Último uso</dt><dd>${fmt(p.lastUsed)}</dd>
      <dt>Carpeta</dt><dd class="path">${esc(p.dir)}</dd></dl></div>
    <div class="modal-foot"><button class="btn ghost" data-act="quickclip" data-id="${p.id}" style="margin-right:auto">${ic('phone')}Enviar cuenta</button><button class="btn ghost" data-act="folder" data-id="${p.id}">${ic('folder')}Abrir carpeta</button><button class="btn ghost" data-act="edit" data-id="${p.id}">${ic('edit')}Editar</button>${launchBtn(p)}</div>`);
  m.querySelectorAll('[data-x]').forEach((b) => (b.onclick = closeModal));
  if ($('#reveal', m)) $('#reveal', m).onclick = async (e) => { $('#pw', m).textContent = await call('profile:password', p.id); e.currentTarget.remove(); };
}

function showMenu(btn, p) {
  const menu = $('#menu');
  const lists = S.lists.filter((l) => l.id !== p.listId);
  menu.innerHTML = `
    ${p.running ? `<button data-act="focus" data-id="${p.id}">${ic('up')}Traer al frente</button><button data-act="close" data-id="${p.id}">${ic('stop')}Cerrar navegador</button>` : `<button data-act="launch" data-id="${p.id}">${ic('play')}Launch</button>`}
    <button data-act="info" data-id="${p.id}">${ic('info')}Más información</button>
    <button data-act="edit" data-id="${p.id}">${ic('edit')}Editar / renombrar</button>
    <button data-act="photo" data-id="${p.id}">${ic('image')}Cambiar foto</button>
    <button data-act="fav" data-id="${p.id}">${ic('star')}${p.favorite ? 'Quitar de favoritos' : 'Marcar favorito'}</button>
    <button data-act="folder" data-id="${p.id}">${ic('folder')}Abrir carpeta del perfil</button>
    <button data-act="quickclip" data-id="${p.id}">${ic('phone')}Enviar cuenta a QuickClip</button>
    ${lists.length || p.listId ? '<hr><div class="sub">Mover a lista</div>' : ''}
    ${lists.map((l) => `<button data-act="move" data-id="${p.id}" data-list="${l.id}"><i class="list-dot"></i>${esc(l.name)}</button>`).join('')}
    ${p.listId ? `<button data-act="move" data-id="${p.id}" data-list="">${ic('x')}Quitar de la lista</button>` : ''}
    <hr><button class="red" data-act="delete" data-id="${p.id}">${ic('trash')}Eliminar perfil</button>`;
  menu.hidden = false;
  const r = btn.getBoundingClientRect(), mr = menu.getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(r.right - mr.width, innerWidth - mr.width - 8)) + 'px';
  menu.style.top = (r.bottom + mr.height + 8 > innerHeight ? Math.max(8, r.top - mr.height - 6) : r.bottom + 6) + 'px';
}
const hideMenu = () => ($('#menu').hidden = true);

// ---------- acciones ----------
const P = (id) => S.profiles.find((p) => p.id === id);
const actions = {
  create: () => profileForm(),
  edit: (id) => profileForm(P(id)),
  info: (id) => infoBox(P(id)),
  refresh: async (_, el) => { el.classList.remove('spin'); void el.offsetWidth; el.classList.add('spin'); await load(); },
  async launch(id) {
    const r = await call('profile:launch', id);
    if (r.already) toast('Ese perfil ya está abierto', 'err'); else { toast(`Abriendo ${P(id).name}`); P(id).lastUsed = Date.now(); }
  },
  async close(id) { await call('profile:close', id); },
  async focus(id) { if (!(await call('profile:focus', id))) toast('No se encontró la ventana de ese navegador', 'err'); },
  async quickclip(id) {
    const p = P(id);
    const type = await pickAccountType(p);
    if (!type) return;
    if (!p.hasPassword) toast('Este perfil no tiene contraseña guardada: se envía sin ella', 'err');
    const r = await call('quickclip:send', id, type);
    p.accountType = type;
    toast(r.queued ? `«${p.name}» lista: abre QuickClip en el celular para recibirla` : `Cuenta «${p.name}» enviada a tu celular`);
  },
  async fav(id) { const p = P(id); p.favorite = !p.favorite; render(); await call('profile:update', id, { favorite: p.favorite }); },
  async photo(id) { const r = await call('pick:image'); if (r) { await call('profile:update', id, { avatarSource: r.path }); load(); } },
  folder: (id) => call('profile:folder', id),
  async move(id, el) { await call('profile:update', id, { listId: el.dataset.list || null }); toast(el.dataset.list ? `Movido a ${listName(el.dataset.list)}` : 'Quitado de la lista'); load(); },
  async delete(id) {
    const p = P(id);
    const r = await confirmBox({ title: `¿Eliminar «${p.name}»?`, text: 'Se quitará del launcher. Si está abierto, se cerrará primero.',
      check: 'Borrar también sus datos del navegador (cookies, sesiones, historial, contraseñas). No se puede deshacer.' });
    if (!r) return;
    await call('profile:delete', id, r.checked);
    toast('Perfil eliminado');
    api.on('updating', (u) => {
  const el = $('#updating');
  if (u.step === 'fail') { el.hidden = true; return toast('No se pudo actualizar: ' + u.error, 'err'); }
  el.hidden = false;
  $('#updBar').style.width = (u.step === 'install' ? 100 : u.pct) + '%';
  $('#updText').textContent = u.step === 'install' ? `Instalando la versión ${u.version}…` : `Descargando la versión ${u.version}… ${u.pct}%`;
});
api.call('app:version').then((v) => ($('#version').textContent = 'v' + v));
load();
  },
  menu: (id, el) => showMenu(el, P(id)),
  async openAll() {
    const ids = visible().filter((p) => !p.running).map((p) => p.id);
    if (!ids.length) return toast('No hay perfiles cerrados en esta vista', 'err');
    const r = await call('profiles:launchMany', ids);
    if (r.errors.length) r.errors.forEach((e) => toast(e, 'err'));
    if (r.opened) toast(`${r.opened} navegadores abiertos`);
    api.on('updating', (u) => {
  const el = $('#updating');
  if (u.step === 'fail') { el.hidden = true; return toast('No se pudo actualizar: ' + u.error, 'err'); }
  el.hidden = false;
  $('#updBar').style.width = (u.step === 'install' ? 100 : u.pct) + '%';
  $('#updText').textContent = u.step === 'install' ? `Instalando la versión ${u.version}…` : `Descargando la versión ${u.version}… ${u.pct}%`;
});
api.call('app:version').then((v) => ($('#version').textContent = 'v' + v));
load();
  },
  async closeAll() {
    const inView = view === 'all' ? S.profiles : visible();
    const ids = inView.filter((p) => p.running).map((p) => p.id);
    if (!ids.length) return toast('No hay navegadores abiertos', 'err');
    await call('profiles:closeMany', ids);
    toast(`${ids.length} navegadores cerrados`);
  },
  async newList() { const n = await promptBox('Nueva lista', '', 'Crear'); if (n) { view = await call('list:create', n); load(); } },
  async renameList(id) { const n = await promptBox('Renombrar lista', listName(id)); if (n) { await call('list:rename', id, n); load(); } },
  async deleteList(id) {
    const r = await confirmBox({ title: `¿Eliminar la lista «${listName(id)}»?`, text: 'Los perfiles no se eliminan: quedarán sin lista.' });
    if (!r) return;
    await call('list:delete', id);
    if (view === id) view = 'all';
    api.on('updating', (u) => {
  const el = $('#updating');
  if (u.step === 'fail') { el.hidden = true; return toast('No se pudo actualizar: ' + u.error, 'err'); }
  el.hidden = false;
  $('#updBar').style.width = (u.step === 'install' ? 100 : u.pct) + '%';
  $('#updText').textContent = u.step === 'install' ? `Instalando la versión ${u.version}…` : `Descargando la versión ${u.version}… ${u.pct}%`;
});
api.call('app:version').then((v) => ($('#version').textContent = 'v' + v));
load();
  },
  async detect() { const p = await call('browser:detect'); toast(p ? 'Navegador encontrado' : 'No se encontró ningún Chromium', p ? 'ok' : 'err'); load(); },
  async browse() { if (await call('pick:browser')) load(); },
  async download() { await call('browser:download'); toast('Chromium descargado y configurado'); load(); },
  async pickRoot() { if (await call('pick:folder')) load(); },
  dataDir: () => call('app:dataDir'),
  async backup() { const f = await call('backup:create'); if (f) toast('Copia guardada'); },
  async saveCommonPw() {
    const v = $('#commonPw').value;
    if (!v) return toast('Escribe una contraseña primero', 'err');
    await call('password:setCommon', v);
    toast('Contraseña común guardada: se usará en los perfiles nuevos');
    load();
  },
  async applyCommonPw() {
    const ok = await confirmBox({ title: '¿Poner la contraseña común en todos?', text: `Se sustituirá la contraseña guardada de los ${S.profiles.length} perfiles.`, ok: 'Aplicar a todos', danger: false });
    if (!ok) return;
    const n = await call('password:applyCommon');
    toast(`Contraseña común puesta en ${n} perfiles`);
    load();
  },
  async clearCommonPw() { await call('password:setCommon', ''); toast('Contraseña común quitada'); load(); },
  async restore() {
    const ok = await confirmBox({ title: '¿Restaurar una copia?', text: 'Los perfiles de la copia sustituirán a los que tengan el mismo origen. El resto se conserva.', ok: 'Elegir copia…', danger: false });
    if (!ok) return;
    const n = await call('backup:restore');
    if (n != null) { toast(`${n} perfiles restaurados`); load(); }
  },
};

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act], [data-view], [data-layout]');
  if (!e.target.closest('#menu') && !e.target.closest('[data-act="menu"]')) hideMenu();
  if (!el) {
    const it = e.target.closest('#content .row.on, #content .card.on');
    if (it) actions.focus(it.dataset.id).catch(() => {});
    return;
  }
  e.stopPropagation();
  if (el.dataset.act) {
    if (el.closest('#menu')) hideMenu();
    if (el.closest('.modal') && !['create'].includes(el.dataset.act) && !el.id) closeModal();
    try { await actions[el.dataset.act]?.(el.dataset.id, el); } catch { /* ya avisado */ }
  } else if (el.dataset.view) {
    view = el.dataset.view; render(); $('#content').scrollTop = 0;
  } else if (el.dataset.layout) {
    S.settings.view = el.dataset.layout; render(); call('settings:set', { view: S.settings.view });
  }
});

$('#q').addEventListener('input', (e) => { query = e.target.value.trim(); render(); });
$('#sort').addEventListener('change', (e) => { S.settings.sort = e.target.value; render(); call('settings:set', { sort: S.settings.sort }); });
$('#content').addEventListener('click', async (e) => { // ojo y dado de la contraseña común
  const g = e.target.closest('[data-gen]')?.dataset.gen, inp = $('#commonPw');
  if (!g || !inp) return;
  if (g === 'diceCommon') { inp.value = genPassword(); inp.type = 'text'; }
  if (g === 'eyeCommon') {
    if (!inp.value && S.settings.hasCommonPassword) inp.value = await call('password:revealCommon');
    inp.type = inp.type === 'password' ? 'text' : 'password';
  }
});
$('#content').addEventListener('change', async (e) => {
  const t = e.target;
  if (t.dataset.set) { await call('settings:set', { [t.dataset.set]: t.checked }); S.settings[t.dataset.set] = t.checked; toast('Guardado'); }
  if (t.dataset.num) { const v = Math.max(0, parseInt(t.value, 10) || 0); t.value = v; await call('settings:set', { [t.dataset.num]: v }); S.settings[t.dataset.num] = v; toast('Guardado'); }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { hideMenu(); closeModal(); }
  if (e.ctrlKey && e.key.toLowerCase() === 'f') { e.preventDefault(); $('#q').focus(); }
  if (e.ctrlKey && e.key.toLowerCase() === 'n') { e.preventDefault(); profileForm(); }
});
addEventListener('resize', hideMenu);
$('#content').addEventListener('scroll', hideMenu);

// ---------- arrastrar y soltar: reordenar y mover a listas ----------
let dragId = null;
document.addEventListener('dragstart', (e) => {
  const it = e.target.closest?.('[draggable="true"][data-id]');
  if (!it) return;
  dragId = it.dataset.id;
  e.dataTransfer.effectAllowed = 'move';
  requestAnimationFrame(() => it.classList.add('dragging'));
});
document.addEventListener('dragend', () => {
  dragId = null;
  document.querySelectorAll('.dragging, .drop-before, .drop').forEach((x) => x.classList.remove('dragging', 'drop-before', 'drop'));
});
document.addEventListener('dragover', (e) => {
  if (!dragId) return;
  const target = e.target.closest('#content [data-id], .nav-item[data-list]');
  document.querySelectorAll('.drop-before, .drop').forEach((x) => x !== target && x.classList.remove('drop-before', 'drop'));
  if (!target || target.dataset.id === dragId) return;
  e.preventDefault();
  target.classList.add(target.dataset.list ? 'drop' : 'drop-before');
});
document.addEventListener('drop', async (e) => {
  if (!dragId) return;
  const target = e.target.closest('#content [data-id], .nav-item[data-list]');
  if (!target) return;
  e.preventDefault();
  const id = dragId;
  if (target.dataset.list) { // soltar sobre una lista de la barra lateral
    await call('profile:update', id, { listId: target.dataset.view });
    toast(`Movido a ${listName(target.dataset.view)}`);
    return api.on('updating', (u) => {
  const el = $('#updating');
  if (u.step === 'fail') { el.hidden = true; return toast('No se pudo actualizar: ' + u.error, 'err'); }
  el.hidden = false;
  $('#updBar').style.width = (u.step === 'install' ? 100 : u.pct) + '%';
  $('#updText').textContent = u.step === 'install' ? `Instalando la versión ${u.version}…` : `Descargando la versión ${u.version}… ${u.pct}%`;
});
api.call('app:version').then((v) => ($('#version').textContent = 'v' + v));
load();
  }
  const order = S.profiles.slice().sort((a, b) => a.order - b.order).map((p) => p.id).filter((x) => x !== id);
  order.splice(order.indexOf(target.dataset.id), 0, id);
  order.forEach((pid, i) => (P(pid).order = i));
  render();
  await call('profiles:reorder', order);
});

api.on('updating', (u) => {
  const el = $('#updating');
  if (u.step === 'fail') { el.hidden = true; return toast('No se pudo actualizar: ' + u.error, 'err'); }
  el.hidden = false;
  $('#updBar').style.width = (u.step === 'install' ? 100 : u.pct) + '%';
  $('#updText').textContent = u.step === 'install' ? `Instalando la versión ${u.version}…` : `Descargando la versión ${u.version}… ${u.pct}%`;
});
api.call('app:version').then((v) => ($('#version').textContent = 'v' + v));
load();
