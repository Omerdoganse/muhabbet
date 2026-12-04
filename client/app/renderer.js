'use strict';
// Muhabbet istemcisi
// - Yazılı sohbet, özel mesaj, dosya, anket, karar çarkı, geçici odalar, durumlar (Socket.IO/HTTP)
// - Sesli sohbet ve ekran paylaşımı (WebRTC, eşler arası)
// - Ortak YouTube izleme, Pomodoro, son 30 saniye ses klibi, oda önizlemesi

const $ = (s) => document.querySelector(s);
const desktop = window.muhabbet || null;

// Varsayılan sunucu adresi config.js'den gelir (GitHub'a yüklenmez)
const DEFAULT_SERVER = window.MUHABBET_CONFIG?.defaultServer || 'http://localhost:3000';
const MAX_FILE = 25 * 1024 * 1024;
const CLIP_SECONDS = 30;

const STUN = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];
const ICE = { iceServers: [...STUN] };
// TURN aracı sunucu: doğrudan bağlanamayanlar (telefon hotspot'u, CGNAT) için sunucudan alınır
function loadIce(socket) {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, 5000);
    socket.emit('ice', (r) => {
      clearTimeout(t);
      const turn = Array.isArray(r?.iceServers) ? r.iceServers : [];
      ICE.iceServers = [...STUN, ...turn];
      resolve();
    });
  });
}
const AVATARS = ['🐱', '🐶', '🦊', '🐼', '🐨', '🐯', '🦁', '🐸', '🐵', '🐰', '🐻', '🐧', '🦄', '🐙', '🐹', '🐲'];
const AVATAR_BG = ['#ffd9e8', '#d4ebff', '#fff1b8', '#e6ddff', '#d3f5e3', '#ffe2c6'];
const BUBBLES = ['c-blue', 'c-yellow', 'c-pink', 'c-purple', 'c-green', 'c-orange'];
const NAME_COLORS = ['#3d8bfd', '#d49a00', '#e0457b', '#7c5cff', '#1f9e6b', '#e8772e'];
const WHEEL_COLORS = ['#d4ebff', '#fff1b8', '#ffd9e8', '#e6ddff', '#d3f5e3', '#ffe2c6'];
const EMOJIS = ['😀', '😂', '🤣', '😊', '😍', '😎', '🤔', '😴', '😭', '😡', '🥳', '🤯', '👍', '👎', '👏', '🙏',
  '🔥', '💯', '❤️', '💜', '🎮', '🕹️', '🏆', '⚔️', '🎯', '💀', '👀', '🚀', '⭐', '🎉', 'GG', '🍕'];

const S = {
  socket: null,
  serverUrl: '',
  me: null,
  myName: '',
  users: [],
  textChannels: [], // [{ id, name, temp }]
  voiceChannels: [],
  history: {},
  dms: JSON.parse(localStorage.getItem('dms') || '{}'), // karşı tarafın adı -> mesajlar
  dmBlocked: new Set(JSON.parse(localStorage.getItem('dmBlocked') || '[]')), // özel mesajı engellenen isimler
  lastRead: JSON.parse(localStorage.getItem('lastRead') || '{}'), // kanal -> zaman
  unread: {}, // görünüm anahtarı -> sayı
  view: { type: 'channel', id: 'genel' },
  myVoice: null,
  muted: false,
  deafened: false,
  stream: null,
  screenStream: null,
  camStream: null,
  serverOffset: 0, // sunucu saati - bilgisayar saati (geri sayımlar için)
  peers: new Map(), // userId -> eş bağlantısı
  speaking: new Set(),
  volumes: JSON.parse(localStorage.getItem('volumes') || '{}'), // isim -> 0..1
  micId: localStorage.getItem('micId') || '',
  speakerId: localStorage.getItem('speakerId') || '',
  inVol: Number(localStorage.getItem('inVol') ?? 100) / 100, // mikrofon (giriş) seviyesi, 0-2
  outVol: Number(localStorage.getItem('outVol') ?? 100) / 100, // hoparlör (çıkış) seviyesi, 0-1
  camId: localStorage.getItem('camId') || '',
  noise: localStorage.getItem('noise') !== '0',
  settingsOpen: false,
  stage: { mode: null, user: null }, // mode: 'screen' | 'yt'
  yt: null,
  ytOffset: 0,
  pomo: null,
  pomoOffset: 0,
  pomoMuted: false,
  spun: new Set(),
};

/* ---------------- Yardımcılar ---------------- */
function hash(name) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
}
const pick = (arr, name) => arr[hash(name) % arr.length];

function avatarEl(user, size) {
  const a = document.createElement('div');
  a.className = 'avatar';
  if (user.id) a.dataset.speak = user.id;
  a.style.background = pick(AVATAR_BG, user.name);
  if (size) Object.assign(a.style, { width: size + 'px', height: size + 'px', fontSize: Math.round(size * 0.58) + 'px' });
  a.textContent = pick(AVATARS, user.name);
  a.title = user.name;
  if (user.id && S.speaking.has(user.id)) a.classList.add('speaking');
  return a;
}
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function button(label, onClick, cls = 'chip', title) {
  const b = el('button', cls, label);
  b.type = 'button';
  if (title) b.title = title;
  b.onclick = onClick;
  return b;
}
let toastTimer;
function toast(msg, ms = 3500) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), ms);
}
let actx;
function audioCtx() {
  actx ||= new AudioContext();
  if (actx.state === 'suspended') actx.resume();
  return actx;
}
function beep(freq = 520, dur = 0.12) {
  try {
    const ctx = audioCtx();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.08, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + dur);
  } catch {}
}
function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => { s.remove(); reject(new Error('Sunucuya ulaşılamadı. Adresi kontrol et.')); };
    document.head.appendChild(s);
  });
}
const userById = (id) => S.users.find((u) => u.id === id);
const userByName = (name) => S.users.find((u) => u.name === name && u.id !== S.me);
const fmtSize = (b) => (b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(0) + ' KB' : (b / 1048576).toFixed(1) + ' MB');
const fmtTime = (sec) => {
  sec = Math.max(0, Math.round(sec));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
};
const viewKey = (v) => (v.type === 'channel' ? 'c:' + v.id : v.type === 'money' ? 'm:' : 'd:' + v.name);
const absUrl = (u) => S.serverUrl + u;
const chName = (id) => S.textChannels.find((c) => c.id === id)?.name || S.voiceChannels.find((c) => c.id === id)?.name || id;
const saveLastRead = () => localStorage.setItem('lastRead', JSON.stringify(S.lastRead));
// Sohbeti olan her yer: yazı kanalları + ses odaları (geçici odalar ikisinde de var)
const chatChannel = (id) => {
  const t = S.textChannels.find((c) => c.id === id);
  if (t) return t;
  const v = S.voiceChannels.find((c) => c.id === id);
  return v ? { ...v, voice: true } : null;
};
const allChatIds = () => [...new Set([...S.textChannels, ...S.voiceChannels].map((c) => c.id))];

/* ---------------- ✨ Animasyonlar (Ayarlar'dan kapatılabilir) ---------------- */
// Kapatılınca <html> "no-anim" sınıfı alır: hareketler ve cam bulanıklığı durur, efektler çalışmaz
const animOn = () => !document.documentElement.classList.contains('no-anim');
function applyAnim(on) {
  document.documentElement.classList.toggle('no-anim', !on);
  localStorage.setItem('anim', on ? '1' : '0');
  const c = $('#anim-check');
  if (c) c.checked = on;
}
applyAnim(localStorage.getItem('anim') !== '0');
$('#anim-check').onchange = (e) => applyAnim(e.target.checked);

// Ekranda yağmur gibi düşen semboller (emoji, para)
function rain(container, symbols, count = 18, dur = 1400) {
  if (!animOn() || !container) return;
  const layer = el('div', 'fx-rain');
  container.appendChild(layer);
  for (let i = 0; i < count; i++) {
    const s = el('span', null, symbols[i % symbols.length]);
    s.style.left = Math.random() * 96 + '%';
    s.style.fontSize = Math.round(20 + Math.random() * 20) + 'px';
    s.style.animationDelay = Math.round(Math.random() * 450) + 'ms';
    s.style.animationDuration = Math.round(dur * (0.75 + Math.random() * 0.5)) + 'ms';
    s.style.setProperty('--rot', Math.round(Math.random() * 140 - 70) + 'deg');
    layer.appendChild(s);
  }
  setTimeout(() => layer.remove(), dur * 1.3 + 500);
}
function emojiRain(text) {
  const seg = [...new Intl.Segmenter().segment(text)].map((x) => x.segment).filter((x) => x.trim());
  if (seg.length) rain($('#chat'), seg.slice(0, 3), 20);
}

// "Yazıyor…" göstergesi
const typingMap = {}; // sohbet anahtarı -> Map(isim -> bitiş zamanı)
let typingSent = 0, typingTimer = 0;
function sendWatch() {
  S.socket?.emit('watch', S.view.type === 'channel' ? S.view.id : null);
}
$('#chat-input').addEventListener('input', () => {
  if (!S.socket || !$('#chat-input').value.trim()) return;
  const t = Date.now();
  if (t - typingSent < 2000) return; // en fazla 2 sn'de bir haber ver
  typingSent = t;
  if (S.view.type === 'channel') S.socket.emit('typing', { channel: S.view.id });
  else if (S.view.type === 'dm') {
    const u = userByName(S.view.name);
    if (u) S.socket.emit('typing', { to: u.id });
  }
});
function onTyping({ name, channel, dm }) {
  if (!name || name === S.myName) return;
  const key = dm ? 'd:' + name : 'c:' + channel;
  (typingMap[key] ||= new Map()).set(name, Date.now() + 3500);
  renderTyping();
}
function clearTyping(key, name) {
  if (typingMap[key]?.delete(name)) renderTyping();
}
function renderTyping() {
  const bar = $('#typing-bar');
  const now = Date.now();
  for (const m of Object.values(typingMap)) for (const [n, until] of m) if (until < now) m.delete(n);
  clearTimeout(typingTimer);
  if (Object.values(typingMap).some((m) => m.size)) typingTimer = setTimeout(renderTyping, 1000);
  const names = S.view.type === 'money' ? [] : [...(typingMap[viewKey(S.view)]?.keys() || [])];
  if (!names.length) return bar.classList.add('hidden');
  const who = names.length === 1 ? `${names[0]} yazıyor` : names.length === 2 ? `${names[0]} ve ${names[1]} yazıyor` : `${names.length} kişi yazıyor`;
  const u = S.users.find((x) => x.name === names[0]);
  const dots = el('span', 'typing-dots');
  dots.append(el('i'), el('i'), el('i'));
  const av = avatarEl({ name: names[0], id: u?.id }, 22);
  av.classList.add('typing-av');
  bar.replaceChildren(av, el('span', 'typing-who', who), dots);
  bar.classList.remove('hidden');
}

// Okunmamış rozetlerinin son sayıları (artınca zıplasın diye)
const badgeSeen = {};

// Konuşma halkası: sesin yüksekliği (0-1) avatarın etrafındaki halkayı büyütür
function setLevel(id, rms) {
  const l = Math.min(1, rms * 12).toFixed(2);
  document.querySelectorAll(`[data-speak="${CSS.escape(id)}"]`).forEach((a) => a.style.setProperty('--lvl', l));
}
function addPeerMeter(p) {
  if (p.meter || !p.micStream) return;
  try {
    p.meterSrc = audioCtx().createMediaStreamSource(p.micStream);
    p.meter = audioCtx().createAnalyser();
    p.meter.fftSize = 256;
    p.meterSrc.connect(p.meter);
  } catch {}
}
const lvlBuf = new Float32Array(256);
setInterval(() => {
  if (!animOn() || !S.speaking.size) return;
  for (const id of S.speaking) {
    const p = id === S.me ? null : S.peers.get(id);
    if (!p?.meter) continue;
    p.meter.getFloatTimeDomainData(lvlBuf);
    let sum = 0;
    for (const v of lvlBuf) sum += v * v;
    setLevel(id, Math.sqrt(sum / lvlBuf.length));
  }
}, 90);

// Ses odasına giren / çıkan: kimin yeni geldiğini ve kimin az önce çıktığını hatırla
const voiceAnim = { prev: null, fresh: new Map(), ghosts: [], timer: 0 };
function voiceChanges() {
  const now = Date.now();
  const cur = new Map(S.users.filter((u) => u.voice).map((u) => [u.voice + '|' + u.id, u]));
  if (voiceAnim.prev && animOn()) {
    for (const k of cur.keys()) if (!voiceAnim.prev.has(k)) voiceAnim.fresh.set(k, now);
    for (const [k, u] of voiceAnim.prev) if (!cur.has(k)) voiceAnim.ghosts.push({ ch: u.voice, user: u, at: now });
  }
  voiceAnim.prev = cur;
  for (const [k, t] of voiceAnim.fresh) if (now - t > 600 || !cur.has(k)) voiceAnim.fresh.delete(k);
  voiceAnim.ghosts = voiceAnim.ghosts.filter((g) => now - g.at < 450);
  if (voiceAnim.ghosts.length && !voiceAnim.timer) {
    voiceAnim.timer = setTimeout(() => { voiceAnim.timer = 0; renderVoiceChannels(); }, 470);
  }
  return {
    fresh: new Map([...voiceAnim.fresh].map(([k, t]) => [k, now - t])),
    ghosts: voiceAnim.ghosts.map((g) => ({ ...g, since: now - g.at })),
  };
}

// Pencereler (ayarlar, kumarhane, panel…) tıklanan butondan büyüyerek açılır, kapanınca oraya geri küçülür
let lastPoint = null;
const modalSnap = new Map();
function snapModals() {
  document.querySelectorAll('.modal:not(.hidden) > .modal-card').forEach((c) => modalSnap.set(c, { rect: c.getBoundingClientRect(), scroll: c.scrollTop }));
}
document.addEventListener('pointerdown', (e) => { lastPoint = { x: e.clientX, y: e.clientY, t: Date.now() }; snapModals(); }, true);
document.addEventListener('keydown', snapModals, true);
function modalOpenFx(card) {
  if (!animOn()) return;
  const r = card.getBoundingClientRect();
  const o = lastPoint && Date.now() - lastPoint.t < 1500 ? lastPoint : { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  card._origin = o;
  card.style.setProperty('--fx-dx', Math.round(o.x - (r.left + r.width / 2)) + 'px');
  card.style.setProperty('--fx-dy', Math.round(o.y - (r.top + r.height / 2)) + 'px');
  card.classList.remove('fx-open');
  void card.offsetWidth;
  card.classList.add('fx-open');
  card.addEventListener('animationend', () => card.classList.remove('fx-open'), { once: true });
  modalSnap.set(card, { rect: r, scroll: 0 });
}
function modalCloseFx(card) {
  const snap = modalSnap.get(card);
  modalSnap.delete(card);
  if (!animOn() || !snap || !snap.rect.width) return;
  const r = snap.rect;
  const o = card._origin || { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  const ghost = card.cloneNode(true);
  ghost.removeAttribute('id');
  ghost.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
  ghost.classList.remove('fx-open');
  ghost.classList.add('fx-ghost');
  Object.assign(ghost.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
  ghost.style.setProperty('--fx-dx', Math.round(o.x - (r.left + r.width / 2)) + 'px');
  ghost.style.setProperty('--fx-dy', Math.round(o.y - (r.top + r.height / 2)) + 'px');
  document.body.appendChild(ghost);
  ghost.scrollTop = snap.scroll;
  setTimeout(() => ghost.remove(), 400);
}
const modalObserver = new MutationObserver((muts) => {
  for (const m of muts) {
    const card = m.target.querySelector(':scope > .modal-card');
    if (!card) continue;
    const was = (m.oldValue || '').split(/\s+/).includes('hidden');
    const now = m.target.classList.contains('hidden');
    if (was && !now) modalOpenFx(card);
    else if (!was && now) modalCloseFx(card);
  }
});
document.querySelectorAll('.modal').forEach((m) => modalObserver.observe(m, { attributes: true, attributeFilter: ['class'], attributeOldValue: true }));

// Cihaz kimliği: bu bilgisayar için ilk açılışta bir kez üretilen rastgele kod (ör. K7QX-M2PA).
// IP değişse, isim değişse de aynı kalır; sadece admin panelinde görünür.
function deviceId() {
  let id = localStorage.getItem('deviceId');
  if (!/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(id || '')) {
    const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // karışan harfler (0/O, 1/I) yok
    const r = crypto.getRandomValues(new Uint8Array(8));
    const s = [...r].map((b) => abc[b % abc.length]).join('');
    id = s.slice(0, 4) + '-' + s.slice(4);
    localStorage.setItem('deviceId', id);
  }
  return id;
}

/* ---------------- Genel pencere ---------------- */
let dialogClose = null;
function openDialog(title, body, actions = []) {
  $('#dialog .modal-card').classList.remove('wide');
  $('#dialog-title').textContent = title;
  $('#dialog-body').replaceChildren(...[].concat(body));
  const box = $('#dialog-actions');
  box.replaceChildren();
  for (const a of actions) box.appendChild(button(a.label, a.onClick, a.primary ? 'btn-primary' : 'btn-ghost'));
  $('#dialog').classList.remove('hidden');
  return new Promise((resolve) => {
    dialogClose = (v) => {
      $('#dialog').classList.add('hidden');
      dialogClose = null;
      resolve(v);
    };
  });
}
const closeDialog = (v = null) => dialogClose?.(v);
$('#dialog').addEventListener('mousedown', (e) => { if (e.target.id === 'dialog') closeDialog(); });

function field(label, input) {
  const l = el('label', null, label);
  l.appendChild(input);
  return l;
}
function inputEl(placeholder, value = '', max = 100) {
  const i = el('input');
  i.placeholder = placeholder;
  i.value = value;
  i.maxLength = max;
  i.autocomplete = 'off';
  return i;
}

/* ---------------- Giriş ---------------- */
$('#name').value = localStorage.getItem('name') || '';
$('#server').value =
  localStorage.getItem('server') || (location.protocol.startsWith('http') ? location.origin : DEFAULT_SERVER);

$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('#name').value.trim();
  const server = $('#server').value.trim();
  if (!name || !server) return;
  clearTimeout(pendingRetry);
  $('#login-btn').disabled = true;
  $('#login-error').textContent = '';
  try {
    await connect(name, server);
    localStorage.setItem('name', name);
    localStorage.setItem('server', server);
    $('#join-pass-row').classList.add('hidden');
    desktop?.setServer?.(S.serverUrl);
    audioCtx();
  } catch (err) {
    $('#login-error').textContent = err.message;
    // Giriş şifresi isteniyor: şifre kutusunu göster
    if (err.kind === 'need-pass') {
      $('#join-pass-row').classList.remove('hidden');
      $('#join-pass').focus();
    }
    // Admin onayı bekleniyor: birkaç saniyede bir kendiliğinden tekrar dene
    if (err.kind === 'pending') {
      pendingRetry = setTimeout(() => {
        if (!$('#login').classList.contains('hidden')) $('#login-form').requestSubmit();
      }, 8000);
    }
  } finally {
    $('#login-btn').disabled = false;
  }
});
let pendingRetry = null;
// Kullanıcı ismini değiştirmeye başlarsa otomatik tekrar denemeyi durdur
$('#name').addEventListener('input', () => clearTimeout(pendingRetry));

async function connect(name, url) {
  url = url.replace(/\/+$/, '');
  // "https://" yazılmamışsa ekle (yerel ağ adresleri için http)
  if (!/^https?:\/\//i.test(url)) {
    const local = /^(localhost|127\.|192\.168\.|10\.|\d+\.\d+\.\d+\.\d+)/.test(url);
    url = (local ? 'http://' : 'https://') + url;
  }
  if (!window.io) await loadScript(url + '/socket.io/socket.io.js');

  return new Promise((resolve, reject) => {
    const socket = io(url, { reconnectionDelayMax: 5000 });
    let first = true;
    const timer = setTimeout(() => {
      if (first) { socket.close(); reject(new Error('Sunucuya bağlanılamadı (zaman aşımı).')); }
    }, 60000); // uyuyan ücretsiz sunucunun uyanması için bekle

    socket.on('connect', () => {
      // Giriş şifresi (yazıldıysa) ve admin anahtarı (admin giriş kontrolüne takılmasın)
      const typed = $('#join-pass').value.trim();
      socket.emit('hello', {
        name, device: deviceId(),
        pass: typed || localStorage.getItem('joinPass') || undefined,
        token: localStorage.getItem('adminToken') || undefined,
      });
      $('#conn-dot').classList.remove('off');
    });
    // Yasaklıysa beklemeden giriş ekranında sebebi göster
    socket.on('kicked', (reason) => {
      if (first) { first = false; clearTimeout(timer); socket.close(); reject(new Error('⛔ ' + reason)); }
    });
    // Giriş kontrolü: şifre gerekli / admin onayı bekleniyor
    for (const [kind, icon] of [['need-pass', '🔑 '], ['pending', '⏳ ']]) {
      socket.on(kind, (msg) => {
        if (!first) return;
        first = false;
        clearTimeout(timer);
        socket.close();
        reject(Object.assign(new Error(icon + msg), { kind }));
      });
    }
    socket.on('init', (d) => {
      S.iceReady = loadIce(socket);
      if (first) {
        first = false;
        clearTimeout(timer);
        const typed = $('#join-pass').value.trim();
        if (typed) localStorage.setItem('joinPass', typed);
        resolve();
      }
      onInit(d);
    });
    socket.on('disconnect', () => {
      $('#conn-dot').classList.add('off');
      dropAllPeers();
      if (!first && $('#login').classList.contains('hidden')) toast('Bağlantı koptu, yeniden bağlanılıyor…'); // giriş ekranındayken (şifre/onay) gösterme
    });
    socket.on('users', onUsers);
    socket.on('money-table', onMoneyTable);
    socket.on('users', () => { if (S.view.type === 'money') renderMoneyView(); }); // çevrimiçi işaretleri
    socket.on('channels', onChannels);
    socket.on('chat', onChat);
    socket.on('msg-update', onMsgUpdate);
    socket.on('game-secret', ({ msgId, word }) => { gameSecrets.set(msgId, word); refreshMsg(msgId); });
    socket.on('game-draw', onGameDraw);
    socket.on('game-error', (m) => toast(m));
    socket.on('dm', onDm);
    socket.on('voice-peers', (ids) => ids.forEach((id) => makePeer(id, true)));
    socket.on('signal', onSignal);
    socket.on('peer-left', closePeer);
    socket.on('speaking', ({ id, speaking }) => setSpeaking(id, speaking));
    socket.on('typing', onTyping);
    socket.on('yt', onYt);
    socket.on('pomo', onPomo);
    S.socket = socket;
    S.serverUrl = url;
    if (typeof casinoAttach === 'function') casinoAttach(socket); // kumarhane (casino.js)
    if (typeof adminAttach === 'function') adminAttach(socket); // admin (admin.js)
  });
}

function onInit(d) {
  S.me = d.you;
  S.serverOffset = (d.now || Date.now()) - Date.now();
  S.textChannels = d.textChannels;
  S.voiceChannels = d.voiceChannels;
  S.users = d.users;
  S.history = d.history;
  if (S.view.type === 'channel' && !chatChannel(S.view.id)) S.view = { type: 'channel', id: 'genel' };
  const fromLogin = !$('#login').classList.contains('hidden');
  $('#login').classList.add('hidden');
  $('#main').classList.remove('hidden');
  // Giriş yapınca paneller sırayla yerine kayar
  if (fromLogin && animOn()) {
    $('#main').classList.add('enter');
    setTimeout(() => $('#main').classList.remove('enter'), 1200);
  }
  const me = userById(S.me);
  S.myName = me.name;
  // Küfürlü isimle girildiyse sunucu "Günahkar" yaptı
  if (d.renamed) toast(`😇 Kullanıcı adında küfür olduğu için adın "${me.name}" oldu.`, 8000);
  // Geçmişteki kendi mesajlarımı sağa hizala (yeniden bağlanınca kimlik değişebilir, isme bak)
  for (const list of Object.values(S.history)) for (const m of list) m.mine = m.userId === S.me || m.name === me.name;
  $('#my-name').textContent = me.name;
  const av = avatarEl(me);
  $('#my-avatar').replaceWith(av);
  av.id = 'my-avatar';
  // Başka kanallarda kaçırılan mesaj sayıları
  for (const id of allChatIds()) {
    if (S.view.type === 'channel' && id === S.view.id) continue;
    const since = S.lastRead[id] || 0;
    const n = (S.history[id] || []).filter((m) => m.ts > since && !m.mine).length;
    if (n) S.unread['c:' + id] = n;
  }
  renderAll();
  sendWatch();
  sendGame();
  desktop?.requestGame?.();
  // Yeniden bağlanınca bulunduğun ses kanalına geri dön
  if (S.myVoice) {
    const ch = S.myVoice;
    S.myVoice = null;
    joinVoice(ch);
  }
  sendState();
}

function onUsers(list) {
  // "Konuşuyor" sinyali sadece aynı ses odasındakilerden gelir: odamda olmayanların ışığını söndür
  // (biri odadan çıkınca ya da ben başka odaya geçince eski ışık yanık kalmasın)
  for (const id of [...S.speaking]) {
    const u = list.find((x) => x.id === id);
    if (id !== S.me && (!u || !S.myVoice || u.voice !== S.myVoice)) S.speaking.delete(id);
  }
  // Ses kanalıma giren/çıkan için bildirim sesi
  if (S.myVoice) {
    const before = new Set(S.users.filter((u) => u.voice === S.myVoice && u.id !== S.me).map((u) => u.id));
    const after = new Set(list.filter((u) => u.voice === S.myVoice && u.id !== S.me).map((u) => u.id));
    if ([...after].some((id) => !before.has(id))) beep(740);
    else if ([...before].some((id) => !after.has(id))) beep(380);
  }
  const prevUsers = S.users;
  S.users = list;
  // İzlediğim ekran paylaşımı bittiyse sahneyi kapat
  if (S.stage.mode === 'screen' && S.stage.user !== S.me && !userById(S.stage.user)?.sharing) closeStage();
  // Odamda biri kamerasını yeni açtıysa ve sahne boşsa görüntülü konuşmayı göster
  if (S.myVoice) {
    const camBefore = new Set(prevUsers.filter((u) => u.camera && u.voice === S.myVoice).map((u) => u.id));
    const newCam = list.find((u) => u.camera && u.voice === S.myVoice && u.id !== S.me && !camBefore.has(u.id));
    if (newCam) {
      toast(`📹 ${newCam.name} kamerasını açtı`);
      if (!S.stage.mode) openVideo();
    }
  }
  renderVideoGrid();
  renderVoiceChannels();
  renderMembers();
  renderDmList();
  renderMyStatus();
  renderHeader();
  for (const p of S.peers.values()) applyPeerAudio(p);
}

function onChannels(d) {
  S.textChannels = d.textChannels;
  S.voiceChannels = d.voiceChannels;
  for (const id of Object.keys(S.history)) if (!chatChannel(id)) delete S.history[id];
  if (S.myVoice && !S.voiceChannels.some((c) => c.id === S.myVoice)) leaveVoice();
  if (S.view.type === 'channel' && !chatChannel(S.view.id)) openView({ type: 'channel', id: 'genel' });
  else renderTextChannels();
  renderVoiceChannels();
}

/* ---------------- Mesajlar ---------------- */
function currentList() {
  return S.view.type === 'channel' ? S.history[S.view.id] || [] : S.dms[S.view.name] || [];
}

function appendIfVisible(key, list, msg) {
  if (viewKey(S.view) !== key) return false;
  const box = $('#messages');
  const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 120;
  box.querySelector('.empty')?.remove();
  const node = messageEl(msg, list[list.length - 2]);
  if (animOn()) node.classList.add('arrive'); // yeni mesaj yaylanarak gelir
  box.appendChild(node);
  if (msg.text && isOnlyEmoji(msg.text)) emojiRain(msg.text); // tek emoji: ekranda emoji yağmuru
  if (atBottom || msg.mine) box.scrollTop = box.scrollHeight;
  box.lastElementChild.querySelectorAll('img').forEach((img) => img.addEventListener('load', () => {
    if (atBottom || msg.mine) box.scrollTop = box.scrollHeight;
  }));
  if (S.view.type === 'channel') {
    S.lastRead[S.view.id] = msg.ts;
    saveLastRead();
  }
  return true;
}

function onChat(msg) {
  msg.mine = msg.userId === S.me;
  if (!msg.mine) clearTyping('c:' + msg.channel, msg.name);
  const list = (S.history[msg.channel] ||= []);
  list.push(msg);
  if (list.length > 100) list.shift();
  const key = 'c:' + msg.channel;
  if (!appendIfVisible(key, list, msg)) {
    S.unread[key] = (S.unread[key] || 0) + 1;
    renderTextChannels();
    renderVoiceChannels();
  }
  if (!msg.mine && !document.hasFocus()) beep(900, 0.08);
}

function onMsgUpdate(msg) {
  const list = S.history[msg.channel];
  const i = list ? list.findIndex((m) => m.id === msg.id) : -1;
  if (i < 0) return;
  msg.mine = list[i].mine;
  list[i] = msg;
  if (viewKey(S.view) === 'c:' + msg.channel) {
    const old = $('#messages').querySelector(`[data-msg="${msg.id}"]`);
    if (old) old.replaceWith(messageEl(msg, list[i - 1]));
  }
}

function onDm(msg) {
  msg.mine = msg.from === S.me;
  if (!msg.mine && S.dmBlocked.has(msg.fromName)) return; // engellenen kişiden gelen özel mesaj gösterilmez
  const other = msg.mine ? msg.toName : msg.fromName;
  if (!msg.mine) clearTyping('d:' + other, other);
  const list = (S.dms[other] ||= []);
  list.push({ id: msg.id, userId: msg.from, name: msg.fromName, text: msg.text, file: msg.file, ts: msg.ts, mine: msg.mine, reply: msg.reply || null });
  if (list.length > 200) list.splice(0, list.length - 200);
  saveDms();
  const key = 'd:' + other;
  if (!appendIfVisible(key, list, list[list.length - 1])) {
    S.unread[key] = (S.unread[key] || 0) + 1;
    if (!msg.mine) toast(`💌 ${msg.fromName}: ${msg.text || '📎 dosya'}`);
  }
  renderDmList();
  if (!msg.mine) beep(1000, 0.1);
}

function saveDms() {
  try { localStorage.setItem('dms', JSON.stringify(S.dms)); } catch {}
}

function sendMessage(text, file, channel) {
  if (!S.socket || (!channel && S.view.type === 'money')) return;
  // Cevap verilen mesaj (sadece şu an açık olan sohbete gönderiliyorsa)
  const reply = !channel || channel === S.view.id ? S.reply : null;
  if (channel || S.view.type === 'channel') {
    S.socket.emit('chat', { channel: channel || S.view.id, text, file, replyTo: reply?.id });
  } else {
    const u = userByName(S.view.name);
    if (!u) return toast(`${S.view.name} şu an çevrimdışı.`);
    S.socket.emit('dm', { to: u.id, text, file, reply });
  }
  if (reply) clearReply();
}

/* ---------------- Mesaja cevap verme ---------------- */
// Cevap verilen mesajın kısa özeti (yazı yoksa ne olduğunu söyle)
function msgSummary(m) {
  if (m.text) return m.text.length > 100 ? m.text.slice(0, 100) + '…' : m.text;
  if (m.file) return (m.file.image ? '📷 ' : '📎 ') + (m.file.name || 'dosya');
  if (m.poll) return '📊 Anket';
  if (m.wheel) return '🎡 Çark';
  if (m.game) return '🎮 Oyun';
  return 'mesaj';
}
function startReply(m) {
  S.reply = { id: m.id, name: m.mine ? S.myName : m.name, text: msgSummary(m) };
  const bar = $('#reply-bar');
  bar.replaceChildren(
    el('span', 'reply-bar-text', `↩ ${S.reply.name} kişisine cevap: `),
    el('span', 'reply-bar-quote', S.reply.text),
    button('✖', clearReply, 'reply-bar-x', 'Cevabı iptal et (Esc)'),
  );
  bar.classList.remove('hidden');
  $('#chat-input').focus();
}
function clearReply() {
  S.reply = null;
  $('#reply-bar').classList.add('hidden');
}
$('#chat-input').addEventListener('keydown', (e) => { if (e.key === 'Escape' && S.reply) clearReply(); });
// Cevaptaki alıntıya tıklayınca asıl mesaja git ve kısa süre parlat
function jumpToMsg(id) {
  const row = $('#messages').querySelector(`[data-msg="${id}"]`);
  if (!row) return toast('Asıl mesaj artık sohbette yok.');
  row.scrollIntoView({ behavior: 'smooth', block: 'center' });
  row.classList.remove('flash');
  void row.offsetWidth;
  row.classList.add('flash');
}
// Kendi mesajını (admin herkesinkini) sil
async function deleteMsg(msg) {
  if (!(await confirmBox('Bu mesaj herkesten silinsin mi?'))) return;
  S.socket.emit('msg-delete', { channel: msg.channel, id: msg.id }, (r) => { if (r?.error) toast(r.error); });
}

$('#chat-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('#chat-input');
  const text = input.value.trim();
  if (!text) return;
  sendMessage(text);
  input.value = '';
  // Gönder tuşundaki uçak uçup geri döner
  if (animOn()) {
    const b = $('#chat-form .send-btn');
    b?.classList.remove('fly');
    void b?.offsetWidth;
    b?.classList.add('fly');
  }
  $('#emoji-panel').classList.add('hidden');
});

function linkify(text, parent) {
  const re = /(https?:\/\/[^\s<]+)/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    parent.appendChild(document.createTextNode(text.slice(last, m.index)));
    const a = el('a', null, m[0]);
    a.href = m[0];
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    parent.appendChild(a);
    last = m.index + m[0].length;
  }
  parent.appendChild(document.createTextNode(text.slice(last)));
}

function fileEl(file) {
  if (file.image) {
    const img = el('img', 'msg-img');
    img.src = absUrl(file.url);
    img.alt = file.name;
    img.loading = 'lazy';
    img.onclick = () => {
      $('#lightbox-img').src = img.src;
      $('#lightbox').classList.remove('hidden');
    };
    return img;
  }
  if (file.audio) {
    const wrap = el('div');
    const a = el('audio', 'msg-audio');
    a.controls = true;
    a.preload = 'none';
    a.src = absUrl(file.url);
    wrap.append(a, el('div', 'clip-label', '🎬 ' + file.name));
    return wrap;
  }
  const a = el('a', 'file-card');
  a.href = absUrl(file.url) + '?name=' + encodeURIComponent(file.name);
  a.download = file.name;
  const info = el('div');
  info.append(el('div', 'f-name', file.name), el('div', 'f-size', fmtSize(file.size)));
  a.append(el('span', 'f-ico', '📄'), info, el('span', 'f-dl', '⬇️'));
  return a;
}

function pollEl(msg) {
  const card = el('div', 'card');
  card.appendChild(el('div', 'card-title', '📊 ' + msg.poll.question));
  const total = msg.poll.options.reduce((s, o) => s + o.voters.length, 0);
  msg.poll.options.forEach((o, i) => {
    const row = el('div', 'poll-opt' + (o.voters.includes(S.myName) ? ' mine' : ''));
    const fill = el('div', 'fill');
    fill.style.width = (total ? (o.voters.length / total) * 100 : 0) + '%';
    row.append(fill, el('span', null, o.text), el('span', 'cnt', String(o.voters.length)));
    row.title = o.voters.join(', ') || 'Henüz oy yok';
    row.onclick = () => S.socket.emit('vote', { channel: msg.channel, msgId: msg.id, option: i });
    card.appendChild(row);
  });
  card.appendChild(el('div', 'poll-voters', total ? `${total} oy · değiştirmek için başka seçeneğe tıkla` : 'Oy vermek için tıkla'));
  return card;
}

function wheelSvg(options) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '-100 -100 200 200');
  const n = options.length;
  const seg = (Math.PI * 2) / n;
  options.forEach((opt, i) => {
    const a0 = i * seg - Math.PI / 2;
    const a1 = a0 + seg;
    const path = document.createElementNS(ns, 'path');
    const large = seg > Math.PI ? 1 : 0;
    path.setAttribute('d', `M0 0 L${98 * Math.cos(a0)} ${98 * Math.sin(a0)} A98 98 0 ${large} 1 ${98 * Math.cos(a1)} ${98 * Math.sin(a1)} Z`);
    path.setAttribute('fill', WHEEL_COLORS[i % WHEEL_COLORS.length]);
    path.setAttribute('stroke', '#fff');
    path.setAttribute('stroke-width', '2');
    svg.appendChild(path);
    const mid = a0 + seg / 2;
    const t = document.createElementNS(ns, 'text');
    t.setAttribute('x', 60 * Math.cos(mid));
    t.setAttribute('y', 60 * Math.sin(mid));
    t.setAttribute('text-anchor', 'middle');
    t.setAttribute('dominant-baseline', 'middle');
    t.setAttribute('font-size', n > 8 ? '9' : '11');
    t.setAttribute('font-weight', '700');
    t.setAttribute('fill', '#3b3355');
    t.setAttribute('transform', `rotate(${(mid * 180) / Math.PI + 90} ${60 * Math.cos(mid)} ${60 * Math.sin(mid)})`);
    t.textContent = opt.length > 12 ? opt.slice(0, 11) + '…' : opt;
    svg.appendChild(t);
  });
  const c = document.createElementNS(ns, 'circle');
  c.setAttribute('r', '10');
  c.setAttribute('fill', '#7c5cff');
  svg.appendChild(c);
  return svg;
}

function wheelEl(msg) {
  const w = msg.wheel;
  const card = el('div', 'card');
  card.appendChild(el('div', 'card-title', '🎡 ' + (w.title || 'Karar çarkı')));
  const box = el('div', 'wheel-box');
  const svg = wheelSvg(w.options);
  box.append(el('div', 'wheel-pointer', '🔻'), svg);
  card.appendChild(box);
  const res = el('div', 'wheel-result');
  card.appendChild(res);
  const seg = 360 / w.options.length;
  const final = 360 * 6 - (w.result + 0.5) * seg;
  const showResult = () => {
    res.textContent = '🎉 ' + w.options[w.result];
    res.classList.add('show');
  };
  // Yeni çevrilen çark dönerek açılır, eskiler sonucu direkt gösterir
  if (!S.spun.has(msg.id) && Date.now() - msg.ts < 8000) {
    S.spun.add(msg.id);
    svg.style.transform = 'rotate(0deg)';
    requestAnimationFrame(() => requestAnimationFrame(() => (svg.style.transform = `rotate(${final}deg)`)));
    res.textContent = 'Dönüyor…';
    setTimeout(() => { showResult(); beep(880, 0.15); }, 4100);
  } else {
    S.spun.add(msg.id);
    svg.style.transition = 'none';
    svg.style.transform = `rotate(${final}deg)`;
    showResult();
  }
  return card;
}

/* ---------------- Mini oyunlar ---------------- */
const gameSecrets = new Map(); // çiz-tahmin et: sadece çizene gelen gizli kelime
const drawBoards = new Map(); // mesaj -> { canvas, ctx } (kart yenilenince çizim kaybolmasın)
const GAME_INFO = {
  xox: ['❌⭕', 'XOX', 'İki kişilik. İlk hamleyi yapan rakip olur.'],
  reflex: ['⚡', 'Refleks yarışı', 'Ekran yeşile dönünce ilk basan kazanır. Erken basan elenir!'],
  trivia: ['❓', 'Bilgi yarışması', '5 soru, her biri 15 saniye. Hızlı cevap ekstra puan.'],
  word: ['🔤', 'Kelime zinciri', 'Son harfle yeni kelime türet. 90 saniye, en çok kelime bulan kazanır.'],
  draw: ['🎨', 'Çiz-tahmin et', 'Sen çiz, arkadaşların 90 saniyede tahmin etsin.'],
  duel: ['⚔️', 'Para düellosu', 'Ortaya para koy, kabul eden olursa yazı-tura atılır. Kazanan hepsini alır!'],
};
// Oyun kartlarını çizen fonksiyonlar (casino.js buraya düelloyu ekler)
const GAME_RENDER = {};
const findMsg = (id) => {
  for (const list of Object.values(S.history)) {
    const m = list.find((x) => x.id === id);
    if (m) return m;
  }
  return null;
};
function refreshMsg(id) {
  const m = findMsg(id);
  if (m) onMsgUpdate(m);
}
const gameAct = (msg, data) => new Promise((res) => {
  const t = setTimeout(() => res(null), 4000); // sunucu cevap vermezse düğme takılı kalmasın
  S.socket.emit('game-act', { msgId: msg.id, ...data }, (r) => {
    clearTimeout(t);
    if (r?.error) toast(r.error);
    res(r);
  });
});
// "Ne kadar süredir" yazıları (ör. oyun süresi)
function fmtDur(ms) {
  const m = Math.max(0, Math.floor(ms / 60000));
  return m < 1 ? 'yeni başladı' : m < 60 ? `${m} dk` : `${Math.floor(m / 60)} sa ${m % 60} dk`;
}
setInterval(() => {
  document.querySelectorAll('[data-since]').forEach((e) => (e.textContent = fmtDur(Date.now() - Number(e.dataset.since))));
}, 30000);

/* ---------------- Şu an oynanan oyun ---------------- */
// Masaüstü uygulaması bilgisayarda açık bilinen bir oyunu bulursa adını bildirir; ayarlardan kapatılabilir
S.shareGame = localStorage.getItem('shareGame') !== '0';
S.localGame = null;
function sendGame() {
  S.socket?.emit('game', S.shareGame && S.localGame ? { name: S.localGame } : null);
}
desktop?.onGame?.((name) => {
  S.localGame = name;
  sendGame();
});

// Geri sayım yazıları her saniye güncellenir
setInterval(() => {
  document.querySelectorAll('[data-ends]').forEach((e) => {
    const left = Math.max(0, Math.ceil((Number(e.dataset.ends) - Date.now()) / 1000));
    e.textContent = `⏱️ ${left} sn`;
  });
}, 500);
const scoreList = (scores) => Object.entries(scores || {}).sort((a, b) => b[1] - a[1]);
function scoreEl(scores, unit = 'puan') {
  const list = scoreList(scores);
  const box = el('div', 'g-scores');
  if (!list.length) return box;
  list.slice(0, 8).forEach(([n, s], i) => box.appendChild(el('div', null, `${['🥇', '🥈', '🥉'][i] || '▫️'} ${n} — ${s} ${unit}`)));
  return box;
}

function gameEl(msg) {
  const g = msg.game;
  const [icon, title] = GAME_INFO[g.type] || ['🎮', 'Oyun'];
  const card = el('div', 'card game');
  const head = el('div', 'card-title', `${icon} ${title}`);
  card.appendChild(head);
  const body = el('div', 'g-body');
  card.appendChild(body);
  ({ xox: xoxEl, reflex: reflexEl, trivia: triviaEl, word: wordEl, draw: drawEl, ...GAME_RENDER }[g.type] || (() => {}))(msg, body, head);
  // Kazananlara verilen oyun parası
  if (g.prize) body.appendChild(el('div', 'g-prize', Object.entries(g.prize).map(([n, v]) => `💰 ${n} +${v} ₺`).join('  ·  ')));
  if (!g.over && g.by === S.myName) card.appendChild(button(g.type === 'duel' ? 'İptal et (para iade)' : 'Oyunu bitir', () => gameAct(msg, { action: 'end' }), 'g-end'));
  return card;
}

function xoxEl(msg, body) {
  const g = msg.game;
  const status = g.over
    ? g.winner === 'draw' ? '🤝 Berabere!' : `🏆 ${g.winner} kazandı!`
    : !g.O ? `${g.X} (❌) rakip bekliyor — bir kareye tıkla ve katıl!` : `Sıra: ${g.turn === 'X' ? g.X + ' ❌' : g.O + ' ⭕'}`;
  body.appendChild(el('div', 'g-status', status));
  const grid = el('div', 'xox');
  g.board.forEach((v, i) => {
    const c = button(v === 'X' ? '❌' : v === 'O' ? '⭕' : '', () => gameAct(msg, { action: 'move', i }), 'xox-cell' + (g.line?.includes(i) ? ' win' : ''));
    c.disabled = g.over || !!v;
    grid.appendChild(c);
  });
  body.appendChild(grid);
  if (g.O) body.appendChild(el('div', 'hint', `❌ ${g.X}  vs  ⭕ ${g.O}`));
}

function reflexEl(msg, body) {
  const g = msg.game;
  const mine = g.results.find((r) => r.name === S.myName);
  const pad = button(
    g.phase === 'ready' ? 'Bekle… yeşil olunca bas!' : g.phase === 'go' ? 'ŞİMDİ BAS!' : 'Bitti',
    () => gameAct(msg, { action: 'tap' }),
    'reflex-pad ' + g.phase,
  );
  pad.disabled = g.phase === 'done' || !!mine;
  body.appendChild(pad);
  if (mine) body.appendChild(el('div', 'g-status', mine.early ? '😅 Erken bastın!' : `⚡ ${mine.ms} ms`));
  if (g.results.length) {
    const list = el('div', 'g-scores');
    const sorted = [...g.results].sort((a, b) => (a.early - b.early) || (a.ms - b.ms));
    sorted.forEach((r, i) => list.appendChild(el('div', null, r.early ? `❌ ${r.name} — erken bastı` : `${['🥇', '🥈', '🥉'][i] || '▫️'} ${r.name} — ${r.ms} ms`)));
    body.appendChild(list);
  }
}

function triviaEl(msg, body) {
  const g = msg.game;
  if (g.over) {
    body.appendChild(el('div', 'g-status', '🏁 Yarışma bitti!'));
    body.appendChild(scoreEl(g.scores));
    return;
  }
  if (!g.q) return;
  const top = el('div', 'g-row');
  top.append(el('span', 'g-status', `Soru ${g.round}/${g.total}`));
  if (g.reveal === null) {
    const cd = el('span', 'g-timer');
    cd.dataset.ends = g.endsAt - S.serverOffset;
    top.appendChild(cd);
  }
  body.appendChild(top);
  body.appendChild(el('div', 'g-question', g.q.text));
  const answeredMe = g.answered.includes(S.myName);
  g.q.options.forEach((o, i) => {
    const cls = g.reveal === null ? '' : i === g.reveal ? ' right' : ' wrong';
    const b = button(o, () => gameAct(msg, { action: 'answer', i }), 'g-opt' + cls);
    b.disabled = g.reveal !== null || answeredMe;
    body.appendChild(b);
  });
  body.appendChild(el('div', 'hint', g.reveal === null
    ? `${g.answered.length} kişi cevapladı${answeredMe ? ' (sen de cevapladın ✔)' : ''}`
    : (g.last[S.myName] ? `+${g.last[S.myName]} puan! 🎉` : 'Bu soruda puan yok')));
  body.appendChild(scoreEl(g.scores));
}

function wordEl(msg, body) {
  const g = msg.game;
  const top = el('div', 'g-row');
  top.append(el('span', 'g-status', g.over ? '🏁 Süre doldu!' : g.lastChar ? `Sıradaki harf: ${g.lastChar.toLocaleUpperCase('tr')}` : 'İlk kelimeyi yaz!'));
  if (!g.over) {
    const cd = el('span', 'g-timer');
    cd.dataset.ends = g.endsAt - S.serverOffset;
    top.appendChild(cd);
  }
  body.appendChild(top);
  const chain = el('div', 'word-chain');
  g.words.slice(-12).forEach((x) => chain.appendChild(el('span', 'word-chip', x.w)));
  body.appendChild(chain);
  if (!g.over) {
    const form = el('form', 'g-form');
    const input = inputEl(g.lastChar ? `${g.lastChar.toLocaleUpperCase('tr')} ile başlayan kelime…` : 'Bir kelime yaz…', '', 20);
    form.append(input, button('Gönder', null, 'btn-primary small'));
    form.lastChild.type = 'submit';
    form.onsubmit = async (e) => {
      e.preventDefault();
      const r = await gameAct(msg, { action: 'word', text: input.value });
      if (r?.ok) input.value = '';
    };
    body.appendChild(form);
  }
  body.appendChild(scoreEl(g.scores, 'kelime'));
}

function drawEl(msg, body) {
  const g = msg.game;
  const isDrawer = g.drawer === S.myName;
  const top = el('div', 'g-row');
  const secret = gameSecrets.get(msg.id);
  top.append(el('span', 'g-status', g.over
    ? (g.winner ? `🏆 ${g.winner} bildi! Kelime: ${g.word}` : `⌛ Kimse bilemedi. Kelime: ${g.word}`)
    : isDrawer ? `Çiz: ${secret ? secret.toLocaleUpperCase('tr') : '…'}` : `${g.drawer} çiziyor: ${g.hint}`));
  if (!g.over) {
    const cd = el('span', 'g-timer');
    cd.dataset.ends = g.endsAt - S.serverOffset;
    top.appendChild(cd);
  }
  body.appendChild(top);
  if (isDrawer && !secret && !g.over) gameAct(msg, { action: 'secret' }).then((r) => r?.word && (gameSecrets.set(msg.id, r.word), refreshMsg(msg.id)));

  // Tuval: kart yenilense de aynı tuval kullanılır
  let board = drawBoards.get(msg.id);
  if (!board) {
    const canvas = el('canvas', 'draw-board');
    canvas.width = 640;
    canvas.height = 420;
    board = { canvas, ctx: canvas.getContext('2d'), color: '#3b3355' };
    drawBoards.set(msg.id, board);
    clearBoard(board);
    S.socket.emit('game-strokes', msg.id, (strokes) => strokes.forEach((s) => paintSeg(board, s)));
    attachDrawing(msg, board);
  }
  board.canDraw = isDrawer && !g.over;
  board.canvas.classList.toggle('can-draw', board.canDraw);
  body.appendChild(board.canvas);

  if (board.canDraw) {
    const tools = el('div', 'draw-tools');
    for (const c of ['#3b3355', '#e0457b', '#3d8bfd', '#1f9e6b', '#faa61a', '#ffffff']) {
      const b = button('', () => { board.color = c; refreshMsg(msg.id); }, 'color-dot' + (board.color === c ? ' on' : ''), c === '#ffffff' ? 'Silgi' : 'Renk');
      b.style.background = c;
      tools.appendChild(b);
    }
    tools.appendChild(button('🗑️ Temizle', () => S.socket.emit('game-draw', { msgId: msg.id, seg: { clear: true } }), 'chip'));
    body.appendChild(tools);
  }
  if (!isDrawer && !g.over) {
    const form = el('form', 'g-form');
    const input = inputEl('Tahminini yaz…', '', 40);
    form.append(input, button('Tahmin et', null, 'btn-primary small'));
    form.lastChild.type = 'submit';
    form.onsubmit = (e) => {
      e.preventDefault();
      if (!input.value.trim()) return;
      gameAct(msg, { action: 'guess', text: input.value });
      input.value = '';
    };
    body.appendChild(form);
  }
  const guesses = el('div', 'g-guesses');
  g.guesses.slice(-6).forEach((x) => guesses.appendChild(el('div', x.ok ? 'ok' : null, `${x.name}: ${x.text}`)));
  body.appendChild(guesses);
}

function clearBoard(board) {
  board.ctx.fillStyle = '#ffffff';
  board.ctx.fillRect(0, 0, board.canvas.width, board.canvas.height);
}
function paintSeg(board, s) {
  if (s.clear) return clearBoard(board);
  const { ctx, canvas } = board;
  ctx.strokeStyle = s.c;
  ctx.lineWidth = s.c === '#ffffff' ? s.w * 4 : s.w;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath();
  s.p.forEach(([x, y], i) => (i ? ctx.lineTo(x * canvas.width, y * canvas.height) : ctx.moveTo(x * canvas.width, y * canvas.height)));
  if (s.p.length === 1) ctx.lineTo(s.p[0][0] * canvas.width + 0.1, s.p[0][1] * canvas.height);
  ctx.stroke();
}
function onGameDraw({ msgId, seg }) {
  const board = drawBoards.get(msgId);
  if (board && !board.selfDrawing) paintSeg(board, seg);
  else if (board && seg.clear) clearBoard(board);
}
// Çizen kişi fareyle çizer; çizgiler küçük parçalar halinde herkese gönderilir
function attachDrawing(msg, board) {
  const { canvas } = board;
  let pts = [];
  let last = null;
  let timer = null;
  const pos = (e) => {
    const r = canvas.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  };
  const flush = () => {
    if (pts.length) S.socket.emit('game-draw', { msgId: msg.id, seg: { p: pts, c: board.color, w: 4 } });
    pts = last ? [last] : [];
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (!board.canDraw) return;
    canvas.setPointerCapture(e.pointerId);
    board.selfDrawing = true;
    last = pos(e);
    pts = [last];
    paintSeg(board, { p: pts, c: board.color, w: 4 });
    timer = setInterval(flush, 60);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!board.selfDrawing) return;
    const p = pos(e);
    paintSeg(board, { p: [last, p], c: board.color, w: 4 });
    last = p;
    pts.push(p);
  });
  const end = () => {
    if (!board.selfDrawing) return;
    clearInterval(timer);
    flush();
    last = null;
    pts = [];
    board.selfDrawing = false;
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
}

$('#game-btn').onclick = () => {
  const grid = el('div', 'game-menu');
  for (const [type, [icon, title, desc]] of Object.entries(GAME_INFO)) {
    const c = el('div', 'game-pick');
    c.append(el('div', 'gp-icon', icon), el('div', 'gp-title', title), el('div', 'gp-desc', desc));
    c.onclick = () => {
      closeDialog();
      if (type === 'duel') return openCasino('duel');
      S.socket.emit('game-new', { channel: S.view.id, type });
    };
    grid.appendChild(c);
  }
  openDialog('🎮 Mini oyunlar', [grid, el('p', 'hint', 'Oyun bu kanaldaki herkese açılır. Ses odası sohbetinde başlatırsan odadakiler birlikte oynar. Kazanan 💰 100 ₺ alır (en az 2 kişi oynamalı).')], [
    { label: 'Kapat', onClick: () => closeDialog() },
  ]);
};

const isOnlyEmoji = (t) => t.length <= 8 && /^(\p{Extended_Pictographic}|‍|️|\s)+$/u.test(t);

function messageEl(msg, prev) {
  // Admin duyurusu: kanalda geniş, renkli kart
  if (msg.announce) {
    const row = el('div', 'msg announce-msg');
    if (msg.id) row.dataset.msg = msg.id;
    const card = el('div', 'announce-card');
    const head = el('div', 'announce-head', `📢 Duyuru · 👑 ${msg.name}`);
    head.appendChild(el('span', 'msg-time', new Date(msg.ts).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })));
    const text = el('div', 'announce-text');
    linkify(msg.text, text);
    card.append(head, text);
    row.appendChild(card);
    if (S.isAdmin && msg.channel && typeof adminDeleteBtn === 'function') row.appendChild(adminDeleteBtn(msg));
    return row;
  }
  const sender = msg.mine ? '__me' : msg.name;
  const prevSender = prev ? (prev.mine ? '__me' : prev.name) : null;
  const cont = prev && prevSender === sender && msg.ts - prev.ts < 5 * 60 * 1000 && !msg.poll && !msg.wheel && !msg.game;
  const row = el('div', 'msg' + (cont ? ' cont' : '') + (msg.mine ? ' mine' : ''));
  if (msg.id) row.dataset.msg = msg.id;
  row.appendChild(avatarEl({ id: msg.userId, name: msg.name }, 36));
  const body = el('div', 'msg-body');
  if (!cont) {
    const head = el('div', 'msg-head');
    const n = el('span', 'msg-name', msg.mine ? 'Sen' : msg.name);
    n.style.color = pick(NAME_COLORS, msg.name);
    head.append(n, el('span', 'msg-time', new Date(msg.ts).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })));
    body.appendChild(head);
  }
  // Bu mesaj başka bir mesaja cevapsa üstte alıntısı
  if (msg.reply) {
    const q = el('div', 'reply-quote');
    q.append(el('b', null, '↩ ' + msg.reply.name), document.createTextNode(' ' + msg.reply.text));
    q.title = 'Asıl mesaja git';
    q.onclick = () => jumpToMsg(msg.reply.id);
    body.appendChild(q);
  }
  if (msg.text) {
    const b = el('div', 'bubble ' + pick(BUBBLES, msg.name) + (isOnlyEmoji(msg.text) ? ' only-emoji' : ''));
    linkify(msg.text, b);
    body.appendChild(b);
  }
  if (msg.file) body.appendChild(fileEl(msg.file));
  if (msg.poll) body.appendChild(pollEl(msg));
  if (msg.wheel) body.appendChild(wheelEl(msg));
  if (msg.game) body.appendChild(gameEl(msg));
  row.appendChild(body);
  // Üstüne gelince: ↩ cevapla, 🗑 sil (kendi mesajın; admin herkesinkini)
  if (msg.id) {
    const tools = el('div', 'msg-tools');
    tools.appendChild(button('↩', (e) => { e.stopPropagation(); startReply(msg); }, 'msg-tool', 'Cevapla'));
    if (msg.channel && (msg.mine || S.isAdmin)) tools.appendChild(button('🗑', (e) => { e.stopPropagation(); deleteMsg(msg); }, 'msg-tool', msg.mine ? 'Mesajımı sil' : 'Mesajı herkesten sil (admin)'));
    row.appendChild(tools);
  }
  return row;
}

// "Neler kaçırdım?" özeti
function missedEl(missed) {
  const box = el('div', 'missed');
  const counts = {};
  let images = 0, files = 0, polls = 0, wheels = 0;
  for (const m of missed) {
    counts[m.name] = (counts[m.name] || 0) + 1;
    if (m.file?.image) images++;
    else if (m.file) files++;
    if (m.poll) polls++;
    if (m.wheel) wheels++;
  }
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([n, c]) => `${n} (${c})`).join(', ');
  const parts = [`👋 Sen yokken <b>${missed.length}</b> mesaj yazıldı`];
  const extra = [];
  if (images) extra.push(`📷 ${images} fotoğraf`);
  if (files) extra.push(`📎 ${files} dosya`);
  if (polls) extra.push(`📊 ${polls} anket`);
  if (wheels) extra.push(`🎡 ${wheels} çark`);
  const lastPoll = [...missed].reverse().find((m) => m.poll);
  box.append(el('div', null, ''), el('div'), el('div'));
  box.children[0].innerHTML = parts[0];
  box.children[1].textContent = '✍️ En çok yazanlar: ' + top + (extra.length ? ' · ' + extra.join(' · ') : '');
  if (lastPoll) {
    const best = [...lastPoll.poll.options].sort((a, b) => b.voters.length - a.voters.length)[0];
    box.children[2].textContent = `🗳️ Son anket "${lastPoll.poll.question}": şu an önde → ${best.text} (${best.voters.length} oy)`;
  }
  return box;
}

function renderHeader() {
  const icon = $('#chat-icon');
  const input = $('#chat-input');
  $('#header-tools').classList.toggle('hidden', S.view.type !== 'channel');
  // Para tablosunda mesaj yazılmaz
  $('#chat-form').classList.toggle('hidden', S.view.type === 'money');
  if (S.view.type === 'money') {
    icon.className = 'chat-icon';
    icon.style.background = '';
    icon.textContent = '💰';
    $('#chat-title').textContent = 'para-tablosu';
    $('#chat-sub').textContent = '🔴 Canlı · herkesin oyun parası';
    return;
  }
  if (S.view.type === 'channel') {
    const ch = chatChannel(S.view.id);
    icon.className = 'chat-icon';
    icon.style.background = '';
    icon.textContent = ch?.temp ? '⏳' : ch?.voice ? '🔊' : '#';
    $('#chat-title').textContent = ch?.name || S.view.id;
    const inside = S.users.filter((u) => u.voice === S.view.id).length;
    $('#chat-sub').textContent = ch?.temp
      ? 'Geçici oda · son kişi çıkınca silinir'
      : ch?.voice
        ? `Ses odası sohbeti · ${inside ? inside + ' kişi içeride' : 'şu an kimse yok'}`
        : 'Herkese açık kanal';
    input.placeholder = `#${ch?.name || S.view.id} kanalına mesaj yaz…`;
    input.disabled = false;
  } else {
    const online = !!userByName(S.view.name);
    icon.className = 'chat-icon avatar';
    icon.style.background = pick(AVATAR_BG, S.view.name);
    icon.textContent = pick(AVATARS, S.view.name);
    $('#chat-title').textContent = S.view.name;
    $('#chat-sub').textContent = online ? '🟢 Çevrimiçi · özel sohbet' : '⚪ Çevrimdışı';
    input.placeholder = online ? `${S.view.name} kişisine özel mesaj…` : `${S.view.name} şu an çevrimdışı`;
    input.disabled = !online;
  }
}

function renderMessages() {
  // Kanal değişince mesaj alanı yumuşakça kayarak gelir
  const vk = viewKey(S.view);
  if (vk !== lastViewKey) {
    const mb = $('#messages');
    mb.classList.remove('view-in');
    void mb.offsetWidth;
    if (lastViewKey !== null) mb.classList.add('view-in');
    lastViewKey = vk;
  }
  if (S.view.type === 'money') return renderMoneyView();
  const box = $('#messages');
  box.replaceChildren();
  const list = currentList();
  if (!list.length) {
    const e = el('div', 'empty');
    e.appendChild(el('span', 'big', S.view.type === 'channel' ? '💬' : '💌'));
    e.appendChild(document.createTextNode(
      S.view.type === 'channel'
        ? `#${chName(S.view.id)} kanalının başlangıcı. İlk mesajı sen yaz!`
        : `${S.view.name} ile özel sohbetin başlangıcı. Bu mesajları sadece ikiniz görebilir.`,
    ));
    box.appendChild(e);
  }
  // Kanalda kaçırılan mesajlar: özet + "yeni mesajlar" çizgisi
  let divider = null;
  const since = S.view.type === 'channel' ? S.lastRead[S.view.id] || 0 : Infinity;
  const missed = list.filter((m) => m.ts > since && !m.mine);
  list.forEach((m, i) => {
    if (!divider && missed.length && m === missed[0]) {
      if (missed.length >= 5) box.appendChild(missedEl(missed));
      divider = el('div', 'new-divider', 'YENİ MESAJLAR');
      box.appendChild(divider);
    }
    box.appendChild(messageEl(m, list[i - 1]));
  });
  const scroll = () => {
    if (divider && since) box.scrollTop = divider.offsetTop - 80;
    else box.scrollTop = box.scrollHeight;
  };
  scroll();
  box.querySelectorAll('img').forEach((img) => img.addEventListener('load', scroll, { once: true }));
  if (S.view.type === 'channel' && list.length) {
    S.lastRead[S.view.id] = list[list.length - 1].ts;
    saveLastRead();
  }
  renderHeader();
}

/* ---------------- Animasyonlu geçişler ---------------- */
// Kanal listesinde seçili kanalın arkasında duran, kanaldan kanala kayarak giden ışıklı seçim
let glowRaf = 0;
function moveGlow() {
  cancelAnimationFrame(glowRaf);
  glowRaf = requestAnimationFrame(() => {
    const list = document.querySelector('.channels');
    if (!list) return;
    let g = list.querySelector('.sel-glow');
    if (!g) {
      g = el('div', 'sel-glow');
      list.prepend(g);
    }
    list.querySelectorAll('.channel.sel').forEach((c) => c.classList.remove('sel'));
    const target = [...list.querySelectorAll('.channel[data-vk]')].find((c) => c.dataset.vk === viewKey(S.view));
    if (!target || !target.offsetParent) { g.classList.remove('show'); return; }
    target.classList.add('sel');
    const first = !g.classList.contains('show');
    if (first) g.classList.add('no-anim'); // ilk açılışta yukarıdan uçarak gelmesin
    g.style.transform = `translateY(${target.offsetTop}px)`;
    g.style.height = target.offsetHeight + 'px';
    g.style.left = target.offsetLeft + 'px';
    g.style.width = target.offsetWidth + 'px';
    g.classList.add('show');
    if (first) requestAnimationFrame(() => g.classList.remove('no-anim'));
  });
}
// Ses odalarındaki kişi listesi açılıp kapanınca kanalların yeri değişir; ışık da peşinden gitsin
if (window.ResizeObserver) {
  const ro = new ResizeObserver(() => moveGlow());
  ['#text-channels', '#dm-list', '#voice-channels'].forEach((s) => { const n = $(s); if (n) ro.observe(n); });
}

// Sekmelerde (kumarhane, admin paneli) seçili sekmenin arkasındaki baloncuk eski sekmeden yenisine kayar
function slideTabs(box) {
  const on = box.querySelector('.cz-tab.on');
  if (!on) return;
  box.classList.add('has-glider');
  const g = el('div', 'tab-glider no-anim');
  box.prepend(g);
  const place = (p) => { g.style.transform = `translate(${p.x}px, ${p.y}px)`; g.style.width = p.w + 'px'; g.style.height = p.h + 'px'; };
  if (box._glider) place(box._glider);
  // Pencere yeni açılıyorsa ölçüler bir kare sonra belli olur
  requestAnimationFrame(() => {
    const to = { x: on.offsetLeft, y: on.offsetTop, w: on.offsetWidth, h: on.offsetHeight };
    if (!to.w) { g.remove(); box.classList.remove('has-glider'); return; }
    if (!box._glider) place(to);
    box._glider = to;
    requestAnimationFrame(() => { g.classList.remove('no-anim'); place(to); });
  });
}

let lastViewKey = null;
function openView(view) {
  if (viewKey(view) !== viewKey(S.view)) clearReply();
  S.view = view;
  delete S.unread[viewKey(view)];
  renderTextChannels();
  renderVoiceChannels();
  renderDmList();
  renderMessages();
  sendWatch();
  renderTyping();
  if (!$('#chat-input').disabled) $('#chat-input').focus();
}

/* ---------------- Dosya gönderme ---------------- */
async function uploadBlob(blob, name) {
  const r = await fetch(S.serverUrl + '/upload', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-Filename': encodeURIComponent(name),
      'X-Socket-Id': S.socket.id,
    },
    body: blob,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Yükleme hatası');
  return j;
}

async function uploadFiles(files) {
  for (const f of files) {
    if (f.size > MAX_FILE) { toast(`${f.name} çok büyük (en fazla 25 MB).`); continue; }
    if (S.view.type === 'dm' && !userByName(S.view.name)) { toast(`${S.view.name} şu an çevrimdışı.`); return; }
    toast(`📤 Yükleniyor: ${f.name || 'resim'}…`, 120000);
    try {
      sendMessage('', await uploadBlob(f, f.name || 'resim.png'));
      $('#toast').classList.add('hidden');
    } catch (err) {
      toast('Gönderilemedi: ' + err.message);
    }
  }
}

$('#attach-btn').onclick = () => $('#file-input').click();
$('#file-input').onchange = (e) => {
  uploadFiles([...e.target.files]);
  e.target.value = '';
};
// Panodan yapıştır (Ctrl+V ile ekran görüntüsü gönder)
$('#chat-input').addEventListener('paste', (e) => {
  const files = [...(e.clipboardData?.files || [])];
  if (files.length) {
    e.preventDefault();
    uploadFiles(files);
  }
});
// Sürükle-bırak
let dragDepth = 0;
const chatEl = $('#chat');
chatEl.addEventListener('dragenter', (e) => {
  if (![...e.dataTransfer.types].includes('Files')) return;
  dragDepth++;
  $('#drop-overlay').classList.remove('hidden');
});
chatEl.addEventListener('dragleave', () => {
  if (--dragDepth <= 0) { dragDepth = 0; $('#drop-overlay').classList.add('hidden'); }
});
chatEl.addEventListener('dragover', (e) => e.preventDefault());
chatEl.addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  $('#drop-overlay').classList.add('hidden');
  if (e.dataTransfer.files.length) uploadFiles([...e.dataTransfer.files]);
});
$('#lightbox').onclick = () => $('#lightbox').classList.add('hidden');
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    setFull(false);
    $('#lightbox').classList.add('hidden');
    $('#emoji-panel').classList.add('hidden');
    closeDialog();
  }
});

/* ---------------- Emoji ---------------- */
for (const em of EMOJIS) {
  const b = button(em, () => {
    const input = $('#chat-input');
    const pos = input.selectionStart ?? input.value.length;
    input.value = input.value.slice(0, pos) + em + input.value.slice(pos);
    input.focus();
    input.selectionStart = input.selectionEnd = pos + em.length;
  }, '');
  $('#emoji-panel').appendChild(b);
}
$('#emoji-btn').onclick = () => $('#emoji-panel').classList.toggle('hidden');

/* ---------------- Anket ve karar çarkı ---------------- */
$('#poll-btn').onclick = () => {
  const q = inputEl('Soru (örn. Bu akşam ne oynayalım?)', '', 200);
  const opts = el('textarea');
  opts.placeholder = 'Her satıra bir seçenek yaz\nValorant\nCS2\nMinecraft';
  openDialog('📊 Anket başlat', [field('SORU', q), field('SEÇENEKLER', opts)], [
    { label: 'Vazgeç', onClick: () => closeDialog() },
    {
      label: 'Başlat', primary: true, onClick: () => {
        const options = opts.value.split('\n').map((s) => s.trim()).filter(Boolean);
        if (!q.value.trim() || options.length < 2) return toast('Bir soru ve en az 2 seçenek yaz.');
        S.socket.emit('poll', { channel: S.view.id, question: q.value, options });
        closeDialog();
      },
    },
  ]);
  setTimeout(() => q.focus(), 50);
};

$('#wheel-btn').onclick = () => {
  const t = inputEl('Başlık (örn. Ne oynayalım?)', '', 100);
  const opts = el('textarea');
  opts.placeholder = 'Her satıra bir seçenek yaz (en az 2, en fazla 12)';
  const presets = el('div', 'chips');
  const sets = {
    '🎮 Oyunlar': 'Valorant\nCS2\nLoL\nMinecraft\nFortnite\nRocket League',
    '🍕 Yemek': 'Pizza\nHamburger\nDöner\nLahmacun\nSushi',
    '👥 Çevrimiçiler': () => S.users.map((u) => u.name).join('\n'),
    '🪙 Yazı-Tura': 'Yazı\nTura',
  };
  for (const [label, val] of Object.entries(sets)) {
    presets.appendChild(button(label, () => (opts.value = typeof val === 'function' ? val() : val)));
  }
  openDialog('🎡 Karar çarkı', [field('BAŞLIK', t), presets, field('SEÇENEKLER', opts)], [
    { label: 'Vazgeç', onClick: () => closeDialog() },
    {
      label: 'Çevir!', primary: true, onClick: () => {
        const options = opts.value.split('\n').map((s) => s.trim()).filter(Boolean);
        if (options.length < 2) return toast('En az 2 seçenek yaz.');
        S.socket.emit('wheel', { channel: S.view.id, title: t.value, options });
        closeDialog();
      },
    },
  ]);
};

/* ---------------- Geçici odalar ---------------- */
$('#new-room-btn').onclick = () => {
  const name = inputEl('Oda adı', '', 32);
  const chips = el('div', 'chips');
  for (const s of ['🎮 Bu akşamki maç', '🔫 Valorant 5\'li', '⛏️ Minecraft', '📚 Ders', '🎬 Film gecesi']) {
    chips.appendChild(button(s, () => (name.value = s)));
  }
  const create = () => {
    if (!name.value.trim()) return toast('Odaya bir ad ver.');
    S.socket.emit('create-room', { name: name.value }, (r) => {
      if (r?.error) return toast(r.error);
      closeDialog();
      setTimeout(() => {
        joinVoice(r.id);
        openView({ type: 'channel', id: r.id });
      }, 100);
    });
  };
  name.addEventListener('keydown', (e) => e.key === 'Enter' && create());
  openDialog('⏳ Geçici oda aç', [
    field('ODA ADI', name), chips,
    el('p', 'hint', 'Sesli ve yazılı bir oda açılır. İçindeki son kişi çıkınca oda ve mesajları otomatik silinir.'),
  ], [{ label: 'Vazgeç', onClick: () => closeDialog() }, { label: 'Aç ve gir', primary: true, onClick: create }]);
  setTimeout(() => name.focus(), 50);
};

/* ---------------- Süreli durum ---------------- */
function renderMyStatus() {
  const me = userById(S.me);
  const box = $('#my-status');
  if (me?.status) {
    const left = Math.max(0, me.status.until - Date.now());
    box.textContent = `${me.status.emoji} ${me.status.text} · ${Math.ceil(left / 60000)} dk`;
  } else box.textContent = 'Çevrimiçi · durum ekle';
}
setInterval(renderMyStatus, 30000);

$('#my-info').onclick = () => {
  const me = userById(S.me);
  const emoji = inputEl('😀', me?.status?.emoji || '🎮', 8);
  emoji.style.width = '70px';
  emoji.style.flex = '0 0 70px';
  const text = inputEl('Ne yapıyorsun?', me?.status?.text || '', 60);
  const row = el('div', 'row');
  row.append(emoji, text);
  const presets = el('div', 'chips');
  for (const [e, t] of [['🎮', 'Oyun +1 lazım'], ['🔥', 'Rank kasıyorum'], ['📚', 'Ders çalışıyorum'], ['🍕', 'Yemekteyim'], ['😴', 'AFK'], ['🎧', 'Müzik dinliyorum']]) {
    presets.appendChild(button(`${e} ${t}`, () => { emoji.value = e; text.value = t; }));
  }
  let minutes = 120;
  const durs = el('div', 'chips');
  for (const [label, m] of [['30 dk', 30], ['1 saat', 60], ['2 saat', 120], ['4 saat', 240], ['Bugün', 720]]) {
    const b = button(label, () => {
      minutes = m;
      durs.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c === b));
    });
    if (m === minutes) b.classList.add('on');
    durs.appendChild(b);
  }
  openDialog('💬 Durumunu ayarla', [
    row, presets, field('NE KADAR SÜRSÜN?', durs),
    el('p', 'hint', 'Durumun herkesin listesinde görünür; süresi dolunca kendiliğinden kalkar. Arkadaşların durumuna tıklayıp yanına katılabilir.'),
  ], [
    { label: 'Temizle', onClick: () => { S.socket.emit('status', null); closeDialog(); } },
    {
      label: 'Kaydet', primary: true, onClick: () => {
        if (!text.value.trim()) return toast('Bir durum yaz.');
        S.socket.emit('status', { emoji: emoji.value, text: text.value, minutes });
        closeDialog();
      },
    },
  ]);
};

/* ---------------- Arayüz ---------------- */
function renderAll() {
  renderTextChannels();
  renderDmList();
  renderVoiceChannels();
  renderMembers();
  renderMessages();
  renderMyStatus();
  updateButtons();
}

function badge(key) {
  const n = S.unread[key] || 0;
  // Sayı artınca rozet zıplar (her yeniden çizimde değil, sadece arttığında)
  const prev = badgeSeen[key] || 0;
  badgeSeen[key] = n;
  return n ? el('span', 'badge' + (n > prev ? ' bump' : ''), n > 99 ? '99+' : String(n)) : null;
}

function renderTextChannels() {
  const box = $('#text-channels');
  box.replaceChildren();
  for (const ch of S.textChannels) {
    const active = S.view.type === 'channel' && S.view.id === ch.id;
    const d = el('div', 'channel' + (active ? ' active' : ''));
    d.append(el('span', 'ico', ch.temp ? '⏳' : '#'), el('span', null, ch.name));
    const b = badge('c:' + ch.id);
    if (b) d.appendChild(b);
    d.onclick = () => openView({ type: 'channel', id: ch.id });
    d.dataset.vk = 'c:' + ch.id;
    box.appendChild(d);
  }
  // Canlı para tablosu (mesaj yazılmaz, herkesin parası anlık görünür)
  const m = el('div', 'channel money-channel' + (S.view.type === 'money' ? ' active' : ''));
  m.append(el('span', 'ico', '💰'), el('span', null, 'para-tablosu'), el('span', 'live-dot', 'CANLI'));
  m.onclick = () => openView({ type: 'money' });
  m.dataset.vk = viewKey({ type: 'money' });
  box.appendChild(m);
  moveGlow();
}

/* ---------------- 💰 Canlı para tablosu ---------------- */
S.money = null;
function requestMoney() {
  S.socket?.emit('money-table', (d) => { S.money = d; if (S.view.type === 'money') renderMoneyView(); });
}
function onMoneyTable(d) {
  const prev = new Map((S.money?.players || []).map((p) => [p.name, p.balance]));
  S.money = d;
  if (S.view.type === 'money') renderMoneyView(prev);
}
function renderMoneyView(prev) {
  const box = $('#messages');
  box.replaceChildren();
  const d = S.money;
  if (!d) {
    box.appendChild(el('div', 'empty', 'Yükleniyor…'));
    return requestMoney();
  }
  const lowerTR = (n) => String(n).toLocaleLowerCase('tr');
  const online = new Set(S.users.map((u) => lowerTR(u.name)));
  // Hiç oynamamış çevrimiçi kişiler de başlangıç parasıyla listede olsun
  const players = [...d.players];
  for (const u of S.users) if (!players.some((p) => lowerTR(p.name) === lowerTR(u.name))) players.push({ name: u.name, balance: d.start, played: 0, won: 0, lost: 0 });
  players.sort((a, b) => b.balance - a.balance);
  const total = players.reduce((s, p) => s + p.balance, 0);
  const wrap = el('div', 'money-view');
  wrap.appendChild(el('div', 'money-sum', `👥 ${players.length} oyuncu · toplam ${total.toLocaleString('tr')} ₺ · 🟢 ${players.filter((p) => online.has(lowerTR(p.name))).length} çevrimiçi`));
  const table = el('div', 'money-table');
  const head = el('div', 'money-row head');
  ['#', 'Oyuncu', 'Para', 'Kazanç / kayıp', 'Oyun'].forEach((h) => head.appendChild(el('span', null, h)));
  table.appendChild(head);
  players.forEach((p, i) => {
    const me = lowerTR(p.name) === lowerTR(S.myName);
    const row = el('div', 'money-row' + (me ? ' me' : ''));
    const old = prev?.get(p.name);
    if (old != null && old !== p.balance) row.classList.add(p.balance > old ? 'up' : 'down'); // değişince kısa süre renklenir
    const net = (p.won || 0) - (p.lost || 0);
    row.append(
      el('span', 'money-rank', ['🥇', '🥈', '🥉'][i] || String(i + 1)),
      el('span', 'money-name', (online.has(lowerTR(p.name)) ? '🟢 ' : '⚪ ') + p.name + (me ? ' (sen)' : '')),
      el('span', 'money-bal', p.balance.toLocaleString('tr') + ' ₺'),
      el('span', 'money-net ' + (net > 0 ? 'pos' : net < 0 ? 'neg' : ''), (net > 0 ? '+' : '') + net.toLocaleString('tr') + ' ₺'),
      el('span', 'money-played', String(p.played || 0)),
    );
    table.appendChild(row);
  });
  wrap.appendChild(table);
  wrap.appendChild(el('p', 'hint', 'Kumarhanede ya da mini oyunlarda para değişince tablo kendiliğinden güncellenir. Oyun parası gerçek para değildir.'));
  box.appendChild(wrap);
  renderHeader();
}

function renderDmList() {
  const box = $('#dm-list');
  box.replaceChildren();
  const names = Object.keys(S.dms).sort((a, b) => (S.dms[b].at(-1)?.ts || 0) - (S.dms[a].at(-1)?.ts || 0));
  if (S.view.type === 'dm' && !names.includes(S.view.name)) names.unshift(S.view.name);
  if (!names.length) {
    box.appendChild(el('div', 'empty-small', 'Sağdan birine tıkla 👉'));
    return;
  }
  for (const name of names) {
    const active = S.view.type === 'dm' && S.view.name === name;
    const d = el('div', 'channel' + (active ? ' active' : ''));
    const u = userByName(name);
    d.append(avatarEl({ id: u?.id, name }), el('span', null, name));
    const b = badge('d:' + name);
    const dot = b || el('span', 'online-dot' + (u ? ' on' : ''));
    if (!b) dot.style.marginLeft = 'auto';
    d.appendChild(dot);
    d.appendChild(button('✖', (e) => { e.stopPropagation(); removeDm(name); }, 'dm-x', 'Listeden kaldır / engelle'));
    d.onclick = () => openView({ type: 'dm', name });
    d.dataset.vk = 'd:' + name;
    box.appendChild(d);
  }
  moveGlow();
}

// Özel mesaj konuşmasını listeden kaldır (mesajlar sadece bu bilgisayardan silinir), istenirse engelle
function removeDm(name) {
  const drop = (block) => {
    delete S.dms[name];
    delete S.unread['d:' + name];
    saveDms();
    if (block) {
      S.dmBlocked.add(name);
      localStorage.setItem('dmBlocked', JSON.stringify([...S.dmBlocked]));
    }
    closeDialog();
    if (S.view.type === 'dm' && S.view.name === name) openView({ type: 'channel', id: 'genel' });
    else renderDmList();
    toast(block ? `⛔ ${name} engellendi, artık sana özel mesaj gelmeyecek.` : `${name} listeden kaldırıldı.`);
  };
  openDialog(`💌 ${name}`, [
    el('p', 'hint', `"Listeden kaldır" konuşmayı ve mesajlarını sadece senin bilgisayarından siler. ${name} sana yeniden yazarsa tekrar görünür.`),
    el('p', 'hint', `"Kaldır ve engelle" seçersen ${name} adlı kişiden gelen özel mesajlar sana hiç gösterilmez. Engeli Ayarlar'dan kaldırabilirsin.`),
  ], [
    { label: 'Vazgeç', onClick: () => closeDialog() },
    { label: 'Kaldır ve engelle', onClick: () => drop(true) },
    { label: 'Listeden kaldır', primary: true, onClick: () => drop(false) },
  ]);
}

// Ayarlarda engellenenler listesi
function renderBlocked() {
  const box = $('#blocked-list');
  if (!box) return;
  box.replaceChildren();
  if (!S.dmBlocked.size) return box.appendChild(el('span', 'hint', 'Engellediğin kimse yok.'));
  for (const name of S.dmBlocked) {
    box.appendChild(button(`${name} ✖`, () => {
      S.dmBlocked.delete(name);
      localStorage.setItem('dmBlocked', JSON.stringify([...S.dmBlocked]));
      renderBlocked();
      toast(`${name} engeli kaldırıldı.`);
    }, 'chip', 'Engeli kaldır'));
  }
}

function renderVoiceChannels() {
  const box = $('#voice-channels');
  box.replaceChildren();
  const { fresh, ghosts } = voiceChanges();
  for (const ch of S.voiceChannels) {
    const viewing = S.view.type === 'channel' && S.view.id === ch.id;
    const d = el('div', 'channel' + (ch.id === S.myVoice || viewing ? ' active' : ''));
    d.append(el('span', 'ico', ch.temp ? '⏳' : '🔊'), el('span', null, ch.name));
    if (ch.temp) d.appendChild(el('span', 'temp-tag', 'geçici'));
    const b = ch.temp ? null : badge('c:' + ch.id); // geçici odanın sayacı yazı kanallarında görünüyor
    if (b) d.appendChild(b);
    d.title = 'Katıl ve sohbetini aç';
    // Ses odasına tıklayınca hem odaya girilir hem de o odanın sohbeti açılır
    d.onclick = () => {
      joinVoice(ch.id);
      openView({ type: 'channel', id: ch.id });
    };
    d.onmouseenter = () => showPeek(ch, d);
    d.onmouseleave = hidePeek;
    d.dataset.vk = 'c:' + ch.id;
    box.appendChild(d);

    const wrap = el('div', 'voice-users');
    for (const u of S.users.filter((x) => x.voice === ch.id)) {
      const row = el('div', 'voice-user');
      // Odaya yeni giren kayarak eklenir (yeniden çizilirse animasyon kaldığı yerden devam eder)
      const since = fresh.get(ch.id + '|' + u.id);
      if (since != null) {
        row.classList.add('joining');
        row.style.animationDelay = -since + 'ms';
      }
      row.append(avatarEl(u), el('span', null, u.name));
      const flags = (u.muted ? '🔇' : '') + (u.deafened ? '🙉' : '');
      if (u.camera) {
        const c = button('📷', (e) => { e.stopPropagation(); u.voice === S.myVoice ? openVideo() : toast('Görmek için önce o odaya gir.'); }, 'icon-btn', `${u.name} kamerası açık`);
        c.style.marginLeft = 'auto';
        c.style.width = c.style.height = '26px';
        row.appendChild(c);
      }
      if (u.sharing) {
        const s = button('🖥️', (e) => { e.stopPropagation(); watchScreen(u.id); }, 'icon-btn', `${u.name} ekranını izle`);
        if (!u.camera) s.style.marginLeft = 'auto';
        s.style.width = s.style.height = '26px';
        row.appendChild(s);
      }
      if (flags) row.appendChild(el('span', 'flags', flags));
      // Aynı kanaldaki diğer kişiler için ses seviyesi kaydırıcısı
      if (u.id !== S.me && ch.id === S.myVoice) {
        const vol = el('div', 'vol');
        const r = el('input');
        r.type = 'range';
        r.min = 0;
        r.max = 100;
        r.value = Math.round((S.volumes[u.name] ?? 1) * 100);
        r.title = `${u.name} ses seviyesi`;
        r.oninput = () => {
          S.volumes[u.name] = r.value / 100;
          localStorage.setItem('volumes', JSON.stringify(S.volumes));
          const p = S.peers.get(u.id);
          if (p) applyPeerAudio(p);
        };
        vol.appendChild(r);
        row.appendChild(vol);
      }
      wrap.appendChild(row);
    }
    // Odadan çıkan kısa süre solarak kaybolur
    for (const g of ghosts.filter((x) => x.ch === ch.id)) {
      const row = el('div', 'voice-user leaving');
      row.style.animationDelay = -g.since + 'ms';
      row.append(avatarEl({ name: g.user.name }), el('span', null, g.user.name));
      wrap.appendChild(row);
    }
    box.appendChild(wrap);
  }
  $('#voice-status').classList.toggle('hidden', !S.myVoice);
  $('#vs-channel').textContent = S.myVoice ? chName(S.myVoice) : '';
  $('#share-btn').classList.toggle('on', !!S.screenStream);
  $('#cam-btn').classList.toggle('on', !!S.camStream);
  $('#yt-btn').classList.toggle('on', !!S.yt?.current);
  $('#pomo-btn').classList.toggle('on', !!S.pomo);
  moveGlow();
}

function renderMembers() {
  const box = $('#member-list');
  box.replaceChildren();
  $('#online-count').textContent = S.users.length;
  for (const u of S.users) {
    const isMe = u.id === S.me;
    const row = el('div', 'member' + (isMe ? ' me' : ''));
    const info = el('div');
    info.style.minWidth = '0';
    info.appendChild(el('div', 'm-name', (u.admin ? '👑 ' : '') + u.name + (isMe ? ' (sen)' : '')));
    info.appendChild(el('div', 'sub2', u.voice ? '🔊 ' + chName(u.voice) + (u.sharing ? ' · 🖥️ yayında' : '') : isMe ? 'Çevrimiçi' : '💌 Mesaj gönder'));
    if (u.game) {
      const g = el('div', 'game-line', `🎮 ${u.game.name} · `);
      const t = el('span');
      t.dataset.since = u.game.since - S.serverOffset;
      t.textContent = fmtDur(Date.now() - t.dataset.since);
      g.appendChild(t);
      g.title = `Şu an ${u.game.name} oynuyor`;
      info.appendChild(g);
    }
    if (u.status) {
      const pill = el('div', 'status-pill', `${u.status.emoji} ${u.status.text}`);
      pill.title = isMe ? 'Senin durumun' : u.voice ? 'Tıkla: odasına katıl' : 'Tıkla: mesaj gönder';
      pill.onclick = (e) => {
        e.stopPropagation();
        if (isMe) return $('#my-info').click();
        if (u.voice) joinVoice(u.voice);
        else openView({ type: 'dm', name: u.name });
      };
      info.appendChild(pill);
    }
    row.append(avatarEl(u), info);
    if (!isMe) row.onclick = () => openView({ type: 'dm', name: u.name });
    box.appendChild(row);
  }
}

function setSpeaking(id, on) {
  on ? S.speaking.add(id) : S.speaking.delete(id);
  document.querySelectorAll(`[data-speak="${CSS.escape(id)}"]`).forEach((a) => a.classList.toggle('speaking', on));
}

/* ---------------- Oda önizlemesi ---------------- */
let peekTimer;
function showPeek(ch, anchor) {
  clearTimeout(peekTimer);
  peekTimer = setTimeout(() => {
    const members = S.users.filter((u) => u.voice === ch.id);
    const box = $('#peek');
    box.replaceChildren();
    box.appendChild(el('h4', null, (ch.temp ? '⏳ ' : '🔊 ') + ch.name));
    if (!members.length) {
      box.appendChild(el('div', 'p-sub', 'Şu an kimse yok. Tıkla ve ilk sen gir!'));
    } else {
      const talking = members.filter((u) => S.speaking.has(u.id)).length;
      const mood = talking === 0 ? '🤫 Sessiz' : talking === 1 ? '🙂 Sakin' : talking <= 3 ? '😄 Hareketli' : '🎉 Çok gürültülü';
      box.appendChild(el('div', 'p-sub', `${members.length} kişi · ${mood}`));
      const noise = el('div', 'noise');
      const bar = el('div');
      bar.style.width = Math.min(100, (talking / members.length) * 100) + '%';
      noise.appendChild(bar);
      box.appendChild(noise);
      for (const u of members) {
        const r = el('div', 'p-user');
        r.append(avatarEl(u), el('span', null, u.name + (u.sharing ? ' 🖥️' : '') + (u.muted ? ' 🔇' : '')));
        box.appendChild(r);
      }
      if (members.some((u) => u.sharing)) {
        S.socket.emit('peek', ch.id, (frames) => {
          for (const f of frames || []) {
            box.appendChild(el('div', 'p-sub', `🖥️ ${f.name} ekran paylaşıyor:`));
            const img = el('img');
            img.src = f.frame;
            box.appendChild(img);
          }
        });
      }
    }
    const r = anchor.getBoundingClientRect();
    box.style.left = r.right + 12 + 'px';
    box.style.top = Math.min(r.top, window.innerHeight - 320) + 'px';
    box.classList.remove('hidden');
  }, 300);
}
function hidePeek() {
  clearTimeout(peekTimer);
  $('#peek').classList.add('hidden');
}

/* ---------------- Mikrofon ---------------- */
function micConstraints() {
  return {
    deviceId: S.micId ? { ideal: S.micId } : undefined,
    echoCancellation: S.noise,
    noiseSuppression: S.noise,
    autoGainControl: S.noise,
  };
}

// Bazı cihazlar (ör. Bluetooth ile bağlı telefon) açılırken takılabiliyor: zaman aşımı koy
function getMic(audio, ms = 6000) {
  return new Promise((resolve, reject) => {
    let done = false;
    const t = setTimeout(() => { done = true; reject(Object.assign(new Error('Mikrofon cevap vermedi'), { name: 'TimeoutError' })); }, ms);
    navigator.mediaDevices.getUserMedia({ audio }).then(
      (s) => { clearTimeout(t); if (done) s.getTracks().forEach((x) => x.stop()); else resolve(s); },
      (e) => { clearTimeout(t); if (!done) reject(e); },
    );
  });
}

function micErrorText(err) {
  switch (err.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Windows mikrofonu engelliyor. Başlat > Ayarlar > Gizlilik ve güvenlik > Mikrofon: "Mikrofon erişimi" ve "Masaüstü uygulamalarının mikrofona erişmesine izin ver" açık olsun, sonra Muhabbet\'i kapatıp aç.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'Windows hiç mikrofon görmüyor. Mikrofonu çıkarıp tak; Ayarlar > Sistem > Ses > Giriş kısmında mikrofon görünüyor ve "İzin ver" seçili mi bak.';
    case 'NotReadableError':
    case 'AbortError':
      return 'Mikrofon açılamadı: başka bir program (Discord, Zoom, oyun) tutuyor olabilir. O programı kapat ya da Denetim Masası > Ses > Kayıt > mikrofon > Özellikler > Gelişmiş\'te "Uygulamaların bu cihazın özel denetimini almasına izin ver" işaretini kaldır.';
    case 'TimeoutError': return 'Mikrofon cevap vermedi. Ayarlar (⚙️) kısmından başka bir mikrofon seç.';
    default: return `${err.message || 'bilinmeyen hata'} (${err.name || '?'})`;
  }
}

async function ensureMic() {
  if (S.stream) return S.stream;
  let firstErr = null;
  try {
    S.stream = await getMic(micConstraints());
  } catch (err) {
    firstErr = err;
    if (err.name === 'NotAllowedError' || err.name === 'SecurityError') throw err;
    // Bazı ses sürücüleri yankı/gürültü engelleme ayarlarıyla açılmıyor ya da ilk açılış yavaş:
    // hiçbir ayar vermeden, daha uzun bekleyerek varsayılan mikrofonu dene
    try {
      S.stream = await getMic(true, 10000);
    } catch {}
  }
  if (!S.stream) {
    // Seçili/varsayılan mikrofon çalışmadı: diğer mikrofonları sırayla dene
    let devices = [];
    try {
      devices = (await navigator.mediaDevices.enumerateDevices()).filter(
        (d) => d.kind === 'audioinput' && d.deviceId && !['default', 'communications'].includes(d.deviceId),
      );
    } catch {}
    for (const d of devices) {
      try {
        S.stream = await getMic({ deviceId: { exact: d.deviceId } }, 5000);
        S.micId = d.deviceId;
        localStorage.setItem('micId', S.micId);
        toast('Mikrofon olarak "' + (d.label || 'diğer cihaz') + '" kullanılıyor.');
        break;
      } catch {}
    }
    if (!S.stream) throw firstErr;
  }
  startAnalyser();
  applyMute();
  return S.stream;
}

function releaseMic() {
  if (!S.stream) return;
  S.stream.getTracks().forEach((t) => t.stop());
  S.stream = null;
  stopAnalyser();
}

async function restartMic() {
  if (!S.stream) return;
  const old = S.stream;
  try {
    S.stream = await getMic(micConstraints());
  } catch (err) {
    S.stream = old;
    throw err;
  }
  // Gönderilen iz aynı kalır; sadece yükselticinin girişi yeni mikrofona bağlanır
  startAnalyser();
  old.getTracks().forEach((t) => t.stop());
  applyMute();
}

// Giden ses: mikrofon -> yükseltici (giriş seviyesi) -> diğerlerine gönderilen iz.
// Gönderilen iz mikrofon değişse de aynı kalır.
let sendGain, sendDest;
function micOut() {
  const ctx = audioCtx();
  if (!sendDest) {
    sendGain = ctx.createGain();
    sendDest = ctx.createMediaStreamDestination();
    sendGain.connect(sendDest);
  }
  sendGain.gain.value = S.inVol;
  return sendDest.stream;
}

let meterTimer, srcNode, analyser;
function startAnalyser() {
  stopAnalyser();
  const ctx = audioCtx();
  micOut();
  srcNode = ctx.createMediaStreamSource(S.stream);
  srcNode.connect(sendGain);
  analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  sendGain.connect(analyser);
  if (clip.mix) srcNode.connect(clip.mix);
  const buf = new Float32Array(analyser.fftSize);
  let speaking = false;
  let lastLoud = 0;
  meterTimer = setInterval(() => {
    analyser.getFloatTimeDomainData(buf);
    let sum = 0;
    for (const v of buf) sum += v * v;
    const rms = Math.sqrt(sum / buf.length);
    $('#mic-meter').style.width = Math.min(100, rms * 800) + '%';
    if (speaking && animOn()) setLevel(S.me, rms); // konuşma halkası sesin yüksekliğine göre büyür
    const now = performance.now();
    const live = S.myVoice && !S.muted && !S.deafened;
    if (live && rms > 0.015) lastLoud = now;
    const sp = !!live && now - lastLoud < 300;
    if (sp !== speaking) {
      speaking = sp;
      S.socket?.emit('speaking', sp);
      setSpeaking(S.me, sp);
    }
  }, 60);
}
function stopAnalyser() {
  clearInterval(meterTimer);
  srcNode?.disconnect();
  srcNode = null;
  if (analyser) sendGain?.disconnect(analyser);
  analyser = null;
  if (S.me && S.speaking.has(S.me)) {
    S.socket?.emit('speaking', false);
    setSpeaking(S.me, false);
  }
}

/* ---------------- Sesli sohbet (WebRTC) ---------------- */
async function joinVoice(ch) {
  if (S.myVoice === ch || !S.socket?.connected) return;
  try {
    await ensureMic();
  } catch (err) {
    toast('Mikrofona erişilemedi: ' + micErrorText(err), 12000);
    return;
  }
  await S.iceReady; // TURN bilgisi gelmiş olsun (en fazla 5 sn)
  if (S.myVoice) leaveVoice(true);
  S.myVoice = ch;
  S.socket.emit('join-voice', ch);
  if (S.camStream) S.socket.emit('camera', true); // yeniden bağlanınca kamera açık kalsın
  startClip();
  applyMute();
  beep(660);
  renderVoiceChannels();
}

function leaveVoice(switching) {
  if (!S.myVoice) return;
  stopShare();
  stopCam();
  closeStage();
  dropAllPeers();
  S.socket?.emit('leave-voice');
  S.myVoice = null;
  S.yt = null;
  onPomo({ channel: null, state: null });
  stopClip();
  if (!switching) {
    if (!S.settingsOpen) releaseMic();
    beep(330);
  }
  renderVoiceChannels();
}
$('#leave-btn').onclick = () => leaveVoice();

// "Kibar" eş çakışmada geri adım atar (perfect negotiation): bağlantı kurulduktan sonra
// ekran paylaşımı eklenip çıkarılabilsin diye her iki taraf da yeniden teklif gönderebilir
function makePeer(id, initiator) {
  closePeer(id);
  const pc = new RTCPeerConnection(ICE);
  const p = {
    id, pc, audio: null, screenAudio: null, micStream: null, screen: null, micSender: null, screenSenders: [],
    cam: null, camSenders: [], kinds: { ...(pendingMeta.get(id) || {}) },
    polite: S.me > id, makingOffer: false, ignoreOffer: false, tracksAdded: false, queue: Promise.resolve(), clipSrc: null,
  };
  pendingMeta.delete(id);
  pc.onnegotiationneeded = async () => {
    try {
      p.makingOffer = true;
      await pc.setLocalDescription();
      S.socket.emit('signal', { to: id, data: { description: pc.localDescription } });
    } catch (err) {
      console.warn('negotiation', err);
    } finally {
      p.makingOffer = false;
    }
  };
  pc.onicecandidate = (e) => {
    if (e.candidate) S.socket.emit('signal', { to: id, data: { candidate: e.candidate } });
  };
  pc.ontrack = (e) => onTrack(p, e);
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'failed') {
      // Önce bir kez yeniden dene (ağ değişmiş olabilir), olmazsa haber ver
      if (!p.restarted) {
        p.restarted = true;
        try { pc.restartIce(); return; } catch {}
      }
      const u = userById(id);
      const hasTurn = ICE.iceServers.length > STUN.length;
      toast(`${u ? u.name : 'Bir kullanıcı'} ile bağlantı kurulamadı (ağ/NAT engeli${hasTurn ? '' : ', TURN sunucusu ayarlı değil'}).`, 8000);
    }
    if (pc.connectionState === 'connected') p.restarted = false;
  };
  S.peers.set(id, p);
  if (initiator) addLocalTracks(p);
  return p;
}

// Karşı tarafa hangi yayının mikrofon, ekran ya da kamera olduğunu bildir.
// Sinyaller sırayla gittiği için bu bilgi görüntüden önce ulaşır.
const pendingMeta = new Map(); // henüz bağlantısı olmayan eşlerden gelen bilgiler
function sendMeta(p) {
  const meta = {};
  if (S.stream) meta[micOut().id] = 'mic';
  if (S.screenStream) meta[S.screenStream.id] = 'screen';
  if (S.camStream) meta[S.camStream.id] = 'cam';
  S.socket?.emit('signal', { to: p.id, data: { meta } });
}

function addLocalTracks(p) {
  if (p.tracksAdded || !S.stream) return;
  p.tracksAdded = true;
  sendMeta(p);
  const out = micOut();
  const t = out.getAudioTracks()[0];
  if (t) p.micSender = p.pc.addTrack(t, out);
  if (S.screenStream) p.screenSenders = S.screenStream.getTracks().map((tr) => p.pc.addTrack(tr, S.screenStream));
  if (S.camStream) p.camSenders = S.camStream.getVideoTracks().map((tr) => p.pc.addTrack(tr, S.camStream));
}

function onTrack(p, e) {
  const stream = e.streams[0];
  if (!stream) return;
  // Eski sürümler bilgi göndermez: o zaman her görüntü ekran paylaşımı sayılır
  const kind = p.kinds[stream.id]
    || (e.track.kind === 'video' || (p.micStream && p.micStream.id !== stream.id) || (p.screen && p.screen.id === stream.id) ? 'screen' : 'mic');
  if (kind === 'cam') {
    p.cam = stream;
    stream.onremovetrack = () => {
      if (!stream.getVideoTracks().length) p.cam = null;
      renderVideoGrid();
    };
    renderVideoGrid();
    return;
  }
  if (kind === 'screen') {
    p.screen = stream;
    if (!p.screenAudio) {
      p.screenAudio = new Audio();
      p.screenAudio.autoplay = true;
      document.body.appendChild(p.screenAudio);
    }
    p.screenAudio.srcObject = stream;
    stream.onremovetrack = () => {
      if (!stream.getVideoTracks().length) p.screen = null;
    };
    applyPeerAudio(p);
    if (S.stage.mode === 'screen' && S.stage.user === p.id) watchScreen(p.id);
    return;
  }
  p.micStream = stream;
  if (!p.audio) {
    p.audio = new Audio();
    p.audio.autoplay = true;
    document.body.appendChild(p.audio);
  }
  p.audio.srcObject = stream;
  applyPeerAudio(p);
  p.audio.play().catch(() => {});
  clipAddPeer(p);
  addPeerMeter(p);
}

function onSignal({ from, data }) {
  if (!S.myVoice || !S.stream) return;
  let p = S.peers.get(from);
  if (data.meta) {
    if (p) Object.assign(p.kinds, data.meta);
    else pendingMeta.set(from, { ...(pendingMeta.get(from) || {}), ...data.meta });
    return;
  }
  if (!p) {
    if (data.description?.type !== 'offer') return;
    p = makePeer(from, false);
  }
  // Sinyalleri sırayla işle (ICE adayları açıklamadan önce işlenmesin)
  p.queue = p.queue
    .then(async () => {
      const pc = p.pc;
      if (data.description) {
        const d = data.description;
        const collision = d.type === 'offer' && (p.makingOffer || pc.signalingState !== 'stable');
        p.ignoreOffer = !p.polite && collision;
        if (p.ignoreOffer) return;
        await pc.setRemoteDescription(d);
        if (d.type === 'offer') {
          addLocalTracks(p); // gelen teklifin ses kanalını yeniden kullanır, fazladan pazarlık gerekmez
          await pc.setLocalDescription();
          S.socket.emit('signal', { to: from, data: { description: pc.localDescription } });
        }
      } else if (data.candidate) {
        try {
          await pc.addIceCandidate(data.candidate);
        } catch (err) {
          if (!p.ignoreOffer) throw err;
        }
      }
    })
    .catch((err) => console.warn('signal', err));
}

function closePeer(id) {
  const p = S.peers.get(id);
  if (!p) return;
  p.pc.close();
  p.audio?.remove();
  p.screenAudio?.remove();
  p.clipSrc?.disconnect();
  p.meterSrc?.disconnect();
  S.peers.delete(id);
  setSpeaking(id, false);
  renderVideoGrid();
}
function dropAllPeers() {
  [...S.peers.keys()].forEach(closePeer);
}

function applyPeerAudio(p) {
  const u = userById(p.id);
  const vol = u ? S.volumes[u.name] ?? 1 : 1;
  for (const a of [p.audio, p.screenAudio]) {
    if (!a) continue;
    a.volume = Math.min(1, vol * S.outVol);
    if (S.speakerId && a.setSinkId && a.sinkId !== S.speakerId) a.setSinkId(S.speakerId).catch(() => {});
  }
  if (p.audio) p.audio.muted = S.deafened;
  // Ekran sesi sadece o ekranı izlerken duyulur
  if (p.screenAudio) p.screenAudio.muted = S.deafened || !(S.stage.mode === 'screen' && S.stage.user === p.id);
}

/* ---------------- Ekran paylaşımı ---------------- */
desktop?.onPickSource?.((list) => pickSource(list));

let pickerShown = false;
function pickSource(list) {
  pickerShown = true;
  let chosen = list.find((s) => s.id.startsWith('screen')) || list[0];
  const grid = el('div', 'src-grid');
  for (const s of list) {
    const card = el('div', 'src' + (s === chosen ? ' on' : ''));
    const img = el('img');
    img.src = s.thumb;
    card.append(img, el('div', null, s.name));
    card.onclick = () => {
      chosen = s;
      grid.querySelectorAll('.src').forEach((c) => c.classList.toggle('on', c === card));
    };
    card.ondblclick = () => closeDialog({ id: s.id, audio: audio.checked });
    grid.appendChild(card);
  }
  const audio = el('input');
  audio.type = 'checkbox';
  const lab = el('label', 'check');
  lab.append(audio, document.createTextNode(' Bilgisayar sesini de paylaş (oyun/müzik)'));
  // Bilgisayar sesini paylaşmayı sadece Windows destekliyor
  if (desktop?.platform && desktop.platform !== 'win32') lab.classList.add('hidden');
  return openDialog('🖥️ Neyi paylaşmak istersin?', [
    grid, lab,
    el('p', 'hint', 'İpucu: Ses paylaşırken kulaklık kullan, yoksa arkadaşların kendi seslerini geri duyabilir.'),
  ], [
    { label: 'Vazgeç', onClick: () => closeDialog(null) },
    { label: 'Paylaş', primary: true, onClick: () => closeDialog(chosen ? { id: chosen.id, audio: audio.checked } : null) },
  ]);
}

let peekFrameTimer;
async function startShare() {
  if (!S.myVoice) return toast('Önce bir ses odasına gir.');
  if (desktop && !desktop.onPickSource) {
    return toast('Ekran paylaşımı için uygulamanın yeni sürümü gerekiyor (yeni Muhabbet.exe).', 6000);
  }
  let stream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: true });
  } catch (err) {
    // Seçiciden vazgeçmek sessiz geçer; seçici hiç açılmadıysa nedenini söyle
    if (err.name === 'NotAllowedError' && !pickerShown) {
      toast('Ekran paylaşma izni verilmedi. Arkadaşından yeni Muhabbet.exe\'yi almasını iste (veya sen yeniden indir).', 7000);
    } else if (err.name !== 'NotAllowedError' && err.name !== 'AbortError') toast('Ekran paylaşılamadı: ' + err.message);
    return;
  } finally {
    pickerShown = false;
  }
  if (!S.myVoice) return stream.getTracks().forEach((t) => t.stop());
  S.screenStream = stream;
  const v = stream.getVideoTracks()[0];
  if (v) {
    v.contentHint = 'motion';
    v.onended = stopShare;
  }
  for (const p of S.peers.values()) {
    if (!p.tracksAdded) continue;
    sendMeta(p);
    p.screenSenders = stream.getTracks().map((t) => p.pc.addTrack(t, stream));
  }
  S.socket.emit('sharing', true);
  // Önizleme için birkaç saniyede bir küçük görüntü gönder
  const vid = el('video');
  vid.muted = true;
  vid.srcObject = stream;
  vid.play().catch(() => {});
  const canvas = el('canvas');
  canvas.width = 320;
  canvas.height = 180;
  const sendFrame = () => {
    if (!vid.videoWidth) return;
    canvas.getContext('2d').drawImage(vid, 0, 0, 320, 180);
    S.socket?.emit('peek-frame', canvas.toDataURL('image/jpeg', 0.6));
  };
  setTimeout(sendFrame, 1000);
  peekFrameTimer = setInterval(sendFrame, 4000);
  watchScreen(S.me);
  renderVoiceChannels();
}

function stopShare() {
  if (!S.screenStream) return;
  clearInterval(peekFrameTimer);
  S.screenStream.getTracks().forEach((t) => t.stop());
  S.screenStream = null;
  for (const p of S.peers.values()) {
    for (const s of p.screenSenders) {
      try { p.pc.removeTrack(s); } catch {}
    }
    p.screenSenders = [];
  }
  S.socket?.emit('sharing', false);
  if (S.stage.mode === 'screen' && S.stage.user === S.me) closeStage();
  renderVoiceChannels();
}
$('#share-btn').onclick = () => (S.screenStream ? stopShare() : startShare());

function watchScreen(userId) {
  const isMe = userId === S.me;
  const stream = isMe ? S.screenStream : S.peers.get(userId)?.screen;
  const u = userById(userId);
  if (!isMe && userById(userId)?.voice !== S.myVoice) return toast('İzlemek için önce o odaya gir.');
  openStage('screen', userId);
  $('#stage-title').textContent = isMe ? '🖥️ Ekranını paylaşıyorsun' : `🖥️ ${u?.name || ''} ekranı`;
  const v = $('#stage-video');
  v.classList.remove('hidden');
  if (stream) {
    v.srcObject = stream;
    v.play().catch(() => {});
  } else {
    v.srcObject = null;
    $('#stage-title').textContent += ' (bağlanıyor…)';
  }
  const actions = $('#stage-actions');
  actions.replaceChildren();
  if (isMe) actions.appendChild(button('⏹️ Durdur', stopShare, 'btn-ghost'));
  for (const p of S.peers.values()) applyPeerAudio(p);
}

/* ---------------- Görüntülü konuşma (kamera) ---------------- */
function camErrorText(err) {
  switch (err.name) {
    case 'NotAllowedError': return 'Kamera izni yok. Windows Ayarlar > Gizlilik > Kamera kısmından masaüstü uygulamalarına izin ver.';
    case 'NotFoundError': return 'Bu bilgisayarda kamera bulunamadı.';
    case 'NotReadableError': return 'Kamera başka bir uygulamada (ör. Zoom, Discord) açık olabilir.';
    default: return err.message;
  }
}
// Telefon (Windows Telefon Bağlantısı) ve sanal kameralar: seçim yapılmadıysa bunlar atlanır
const VIRTUAL_CAM = /phone|telefon|galaxy|samsung|iphone|android|link|ba[gğ]l[ıi]|virtual|sanal|obs|droidcam|ivcam|epoccam|camo/i;
const camConstraints = (id) => ({
  width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 24 },
  deviceId: id ? { exact: id } : undefined,
});
const listCams = async () => (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
// Kullanılacak kamera: ayarlardan seçilen; yoksa ilk gerçek (telefon/sanal olmayan) kamera
async function chooseCamId() {
  const cams = await listCams();
  if (S.camId && cams.some((c) => c.deviceId === S.camId)) return S.camId;
  return cams.find((c) => c.label && !VIRTUAL_CAM.test(c.label))?.deviceId || '';
}
async function openCamStream(id) {
  try {
    return await navigator.mediaDevices.getUserMedia({ video: camConstraints(id) });
  } catch (err) {
    if (!id || err.name === 'NotAllowedError') throw err;
    return navigator.mediaDevices.getUserMedia({ video: camConstraints('') }); // seçilen kamera yoksa varsayılan
  }
}

async function startCam() {
  if (!S.myVoice) return toast('Görüntülü konuşmak için önce bir ses odasına gir.');
  let stream;
  try {
    stream = await openCamStream(await chooseCamId());
    // Kamera adları ilk izinden sonra görünür: yanlışlıkla telefon kamerası açıldıysa gerçek kameraya geç
    const label = stream.getVideoTracks()[0]?.label || '';
    if (!S.camId && VIRTUAL_CAM.test(label)) {
      const real = (await listCams()).find((c) => c.label && !VIRTUAL_CAM.test(c.label));
      if (real) {
        stream.getTracks().forEach((t) => t.stop());
        stream = await openCamStream(real.deviceId);
      }
    }
  } catch (err) {
    return toast('Kameraya erişilemedi: ' + camErrorText(err), 6000);
  }
  if (!S.myVoice) return stream.getTracks().forEach((t) => t.stop());
  S.camStream = stream;
  const v = stream.getVideoTracks()[0];
  v.contentHint = 'motion';
  v.onended = stopCam;
  for (const p of S.peers.values()) {
    if (!p.tracksAdded) continue;
    sendMeta(p);
    p.camSenders = [p.pc.addTrack(v, stream)];
  }
  S.socket.emit('camera', true);
  openVideo();
  renderVoiceChannels();
}

function stopCam() {
  if (!S.camStream) return;
  S.camStream.getTracks().forEach((t) => t.stop());
  S.camStream = null;
  for (const p of S.peers.values()) {
    for (const s of p.camSenders) {
      try { p.pc.removeTrack(s); } catch {}
    }
    p.camSenders = [];
  }
  S.socket?.emit('camera', false);
  renderVideoGrid();
  renderVoiceChannels();
}
$('#cam-btn').onclick = () => (S.camStream ? stopCam() : startCam());

// Ayarlardan kamera değişince açık görüntüyü yeni kamerayla değiştir
async function restartCam() {
  if (!S.camStream) return;
  const stream = await openCamStream(S.camId);
  const track = stream.getVideoTracks()[0];
  track.contentHint = 'motion';
  toast('📷 Kamera: ' + (track.label || 'değiştirildi'));
  for (const p of S.peers.values()) for (const s of p.camSenders) await s.replaceTrack(track);
  S.camStream.getTracks().forEach((t) => t.stop());
  track.onended = stopCam;
  S.camStream = stream;
  renderVideoGrid(true);
}

// Sıradaki kameraya geç (ör. telefon kamerasından bilgisayar kamerasına) ve seçimi hatırla
async function switchCam() {
  const cams = await listCams();
  if (cams.length < 2) return toast('Başka kamera bulunamadı.');
  const cur = S.camStream?.getVideoTracks()[0]?.getSettings().deviceId;
  const i = cams.findIndex((c) => c.deviceId === cur);
  S.camId = cams[(i + 1) % cams.length].deviceId;
  localStorage.setItem('camId', S.camId);
  restartCam().catch((err) => toast('Kamera değiştirilemedi: ' + camErrorText(err)));
}

// Kamerası açık olanlar: ben + aynı odada görüntüsü gelmiş olanlar
function videoPeople() {
  const list = [];
  if (S.camStream) list.push({ id: S.me, name: S.myName + ' (sen)', stream: S.camStream, me: true });
  for (const u of S.users) {
    if (u.id === S.me || u.voice !== S.myVoice || !u.camera) continue;
    const p = S.peers.get(u.id);
    list.push({ id: u.id, name: u.name, stream: p?.cam || null });
  }
  return list;
}

function openVideo() {
  if (!S.myVoice) return;
  if (S.stage.mode && S.stage.mode !== 'video') {
    return toast('📹 Görüntülü konuşma açık. Görmek için ses listesindeki 📷 simgesine tıkla.');
  }
  openStage('video');
  renderVideoGrid();
}

const tiles = new Map(); // kişi -> kutucuk (görüntü titremesin diye yeniden kullanılır)
function renderVideoGrid(force) {
  if (S.stage.mode !== 'video') return;
  const people = videoPeople();
  if (!people.length) return closeStage();
  $('#stage-title').textContent = `📹 Görüntülü konuşma · ${people.length} kamera`;
  const actions = $('#stage-actions');
  actions.replaceChildren(button(S.camStream ? '📷 Kameramı kapat' : '📷 Kameramı aç', () => (S.camStream ? stopCam() : startCam()), 'btn-ghost'));
  if (S.camStream) actions.appendChild(button('🔄', switchCam, 'tool-btn', 'Kamera değiştir'));
  const grid = $('#video-grid');
  for (const [id, t] of tiles) {
    if (!people.some((x) => x.id === id)) {
      t.querySelector('video').srcObject = null;
      t.remove();
      tiles.delete(id);
    }
  }
  for (const person of people) {
    let t = tiles.get(person.id);
    if (!t) {
      t = el('div', 'tile' + (person.me ? ' me' : ''));
      t.dataset.speak = person.id;
      const v = el('video');
      v.autoplay = true;
      v.muted = true; // ses zaten ayrı geliyor
      v.playsInline = true;
      t.append(v, el('div', 'tname', person.name), el('div', 'twait', 'Görüntü geliyor…'));
      tiles.set(person.id, t);
    }
    t.classList.toggle('speaking', S.speaking.has(person.id));
    const v = t.querySelector('video');
    if (force || v.srcObject !== person.stream) {
      v.srcObject = person.stream;
      if (person.stream) v.play().catch(() => {});
    }
    t.querySelector('.twait').classList.toggle('hidden', !!person.stream);
    grid.appendChild(t);
  }
}

/* ---------------- Sahne ---------------- */
function openStage(mode, user) {
  if (S.stage.mode === 'yt' && mode !== 'yt') destroyYtPlayer();
  S.stage = { mode, user };
  $('#stage').classList.remove('hidden');
  $('#stage-pip').classList.toggle('hidden', mode !== 'screen' || !document.pictureInPictureEnabled);
  $('#stage-video').classList.toggle('hidden', mode !== 'screen');
  $('#video-grid').classList.toggle('hidden', mode !== 'video');
  $('#yt-wrap').classList.toggle('hidden', mode !== 'yt');
  $('#yt-panel').classList.toggle('hidden', mode !== 'yt');
}
function closeStage() {
  if (S.stage.mode === 'yt') destroyYtPlayer();
  setFull(false);
  if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {});
  $('#stage').classList.remove('pip');
  S.stage = { mode: null, user: null };
  $('#stage').classList.add('hidden');
  const v = $('#stage-video');
  v.srcObject = null;
  for (const t of tiles.values()) t.querySelector('video').srcObject = null;
  tiles.clear();
  $('#video-grid').replaceChildren();
  for (const p of S.peers.values()) applyPeerAudio(p);
}
$('#stage-close').onclick = closeStage;
// Tam ekran: sahne önce uygulama penceresini tamamen kaplar, izin varsa ekranı da kaplar
// (eski masaüstü sürümleri tam ekran iznini reddettiği için pencereyi kaplama yedek olarak çalışır)
function setFull(on) {
  const st = $('#stage');
  if (st.classList.contains('full') === on) return;
  st.classList.toggle('full', on);
  $('#stage-full').textContent = on ? '🗗' : '⛶';
  $('#stage-full').title = on ? 'Tam ekrandan çık (Esc)' : 'Tam ekran';
  if (on) document.documentElement.requestFullscreen?.().catch(() => {});
  else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
$('#stage-full').onclick = () => setFull(!$('#stage').classList.contains('full'));

// Küçük köşe penceresi / büyük görünüm
let stageSize = localStorage.getItem('stageSize') || 'mini';
function applyStageSize() {
  const st = $('#stage');
  st.classList.toggle('mini', stageSize === 'mini');
  st.style.left = st.style.top = st.style.right = '';
  $('#stage-size').textContent = stageSize === 'mini' ? '⤢' : '⤡';
  $('#stage-size').title = stageSize === 'mini' ? 'Büyüt (mesajların üstüne)' : 'Küçült (köşeye al)';
}
$('#stage-size').onclick = () => {
  stageSize = stageSize === 'mini' ? 'large' : 'mini';
  localStorage.setItem('stageSize', stageSize);
  applyStageSize();
};
applyStageSize();

// Köşe penceresini başlığından tutup sürükle
$('#stage-head').addEventListener('mousedown', (e) => {
  const st = $('#stage');
  if (!st.classList.contains('mini') || st.classList.contains('full') || e.target.closest('button, input')) return;
  e.preventDefault();
  const chat = $('#chat').getBoundingClientRect();
  const r = st.getBoundingClientRect();
  const dx = e.clientX - r.left;
  const dy = e.clientY - r.top;
  const move = (ev) => {
    const x = Math.min(Math.max(ev.clientX - dx - chat.left, 8), chat.width - r.width - 8);
    const y = Math.min(Math.max(ev.clientY - dy - chat.top, 8), chat.height - r.height - 8);
    st.style.right = 'auto';
    st.style.left = x + 'px';
    st.style.top = y + 'px';
  };
  const up = () => {
    document.removeEventListener('mousemove', move);
    document.removeEventListener('mouseup', up);
  };
  document.addEventListener('mousemove', move);
  document.addEventListener('mouseup', up);
});

// Ayrı pencere (resim içinde resim): oyunun da üstünde duran bağımsız küçük pencere
$('#stage-pip').onclick = async () => {
  const v = $('#stage-video');
  try {
    if (document.pictureInPictureElement) await document.exitPictureInPicture();
    else await v.requestPictureInPicture();
  } catch (err) {
    toast('Ayrı pencere açılamadı: ' + err.message);
  }
};
$('#stage-video').addEventListener('enterpictureinpicture', () => {
  setFull(false);
  $('#stage').classList.add('pip');
  toast('⧉ Ayrı pencerede izleniyor. Kapatınca buraya geri gelir.');
});
$('#stage-video').addEventListener('leavepictureinpicture', () => $('#stage').classList.remove('pip'));
$('#stage-body').ondblclick = () => setFull(!$('#stage').classList.contains('full'));
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement) setFull(false);
});

/* ---------------- Ortak izleme (YouTube) ---------------- */
let ytApi = null;
let ytPlayer = null;
let ytReady = false;
let ytApplying = 0;
function loadYtApi() {
  ytApi ||= new Promise((resolve, reject) => {
    window.onYouTubeIframeAPIReady = resolve;
    const s = el('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => { ytApi = null; reject(new Error('YouTube yüklenemedi')); };
    document.head.appendChild(s);
  });
  return ytApi;
}
const ytServerNow = () => Date.now() + S.ytOffset;
const ytTarget = () => (S.yt.paused ? S.yt.pos : (ytServerNow() - S.yt.startedAt) / 1000);

function onYt({ channel, state }) {
  if (channel !== S.myVoice) return;
  const prev = S.yt?.current?.vid;
  S.yt = state;
  if (state) S.ytOffset = state.now - Date.now();
  // Yeni video başladığında sahneyi kendiliğinden aç
  if (state?.current && state.current.vid !== prev) {
    if (S.stage.mode !== 'yt' && S.stage.mode !== 'screen') openYt();
    toast(`📺 Şimdi oynuyor: ${state.current.title} (${state.current.by} ekledi)`);
  }
  if (S.stage.mode === 'yt') renderYt();
  renderVoiceChannels();
}

function openYt() {
  if (!S.myVoice) return toast('Birlikte izlemek için önce bir ses odasına gir.');
  openStage('yt');
  renderYt();
}
$('#yt-btn').onclick = () => (S.stage.mode === 'yt' ? closeStage() : openYt());

function destroyYtPlayer() {
  try { ytPlayer?.destroy(); } catch {}
  ytPlayer = null;
  ytReady = false;
  $('#yt-wrap').replaceChildren(el('div'));
  $('#yt-wrap').firstChild.id = 'yt-player';
}

function renderYt() {
  const s = S.yt;
  $('#stage-title').textContent = s?.current ? `📺 ${s.current.title}` : '📺 Birlikte izle — sıraya video ekle';
  const actions = $('#stage-actions');
  actions.replaceChildren();
  if (s?.current) {
    actions.append(
      button('⏪', () => S.socket.emit('yt-control', { action: 'seek', t: Math.max(0, ytTarget() - 10) }), 'tool-btn', '10 sn geri'),
      button(s.paused ? '▶️' : '⏸️', () => S.socket.emit('yt-control', { action: s.paused ? 'play' : 'pause' }), 'tool-btn', 'Oynat / duraklat'),
      button('⏩', () => S.socket.emit('yt-control', { action: 'seek', t: ytTarget() + 10 }), 'tool-btn', '10 sn ileri'),
      button('⏭️', () => S.socket.emit('yt-control', { action: 'skip', vid: s.current.vid }), 'tool-btn', 'Sıradakine geç'),
      button('⏹️', () => S.socket.emit('yt-control', { action: 'stop' }), 'tool-btn', 'Hepsini durdur'),
    );
    const vol = el('input');
    vol.type = 'range';
    vol.min = 0;
    vol.max = 100;
    vol.value = localStorage.getItem('ytVol') || 60;
    vol.style.width = '80px';
    vol.title = 'Ses (sadece sende)';
    vol.oninput = () => {
      localStorage.setItem('ytVol', vol.value);
      ytPlayer?.setVolume?.(Number(vol.value));
    };
    actions.appendChild(vol);
  }
  const q = $('#yt-queue');
  q.replaceChildren();
  if (s?.queue?.length) {
    s.queue.forEach((it, i) => {
      const row = el('div', 'yt-item');
      row.append(el('span', null, `${i + 1}. ${it.title} — ${it.by}`), button('✖', () => S.socket.emit('yt-control', { action: 'remove', index: i }), '', 'Sıradan çıkar'));
      q.appendChild(row);
    });
  } else q.appendChild(el('div', null, s?.current ? 'Sırada başka video yok.' : 'Link yapıştır; herkes aynı anda izler. Müzik için de kullanabilirsin 🎵'));
  syncYt();
}

async function syncYt() {
  const s = S.yt;
  if (S.stage.mode !== 'yt') return;
  if (!s?.current) {
    if (ytPlayer) destroyYtPlayer();
    return;
  }
  try {
    await loadYtApi();
  } catch {
    return toast('YouTube oynatıcısı yüklenemedi.');
  }
  if (S.stage.mode !== 'yt' || !S.yt?.current) return;
  if (!ytPlayer) {
    ytPlayer = new YT.Player('yt-player', {
      videoId: s.current.vid,
      playerVars: { autoplay: 1, controls: 0, disablekb: 1, rel: 0, modestbranding: 1, playsinline: 1, start: Math.floor(ytTarget()) },
      events: {
        onReady: () => {
          ytReady = true;
          ytPlayer.setVolume(Number(localStorage.getItem('ytVol') || 60));
          syncYt();
        },
        onStateChange: (e) => {
          if (e.data === YT.PlayerState.ENDED && S.yt?.current) S.socket.emit('yt-ended', { vid: S.yt.current.vid });
        },
        onError: () => {
          toast('Bu video gömülü oynatılamıyor, sıradakine geçiliyor.');
          if (S.yt?.current) S.socket.emit('yt-control', { action: 'skip', vid: S.yt.current.vid });
        },
      },
    });
    return;
  }
  if (!ytReady) return;
  const target = ytTarget();
  const vid = ytPlayer.getVideoData?.().video_id;
  ytApplying = Date.now();
  if (vid !== s.current.vid) {
    ytPlayer.loadVideoById(s.current.vid, target);
    if (s.paused) setTimeout(() => ytPlayer?.pauseVideo(), 500);
    return;
  }
  const cur = ytPlayer.getCurrentTime();
  if (Math.abs(cur - target) > 2) ytPlayer.seekTo(target, true);
  const st = ytPlayer.getPlayerState();
  if (s.paused && st === YT.PlayerState.PLAYING) ytPlayer.pauseVideo();
  if (!s.paused && st !== YT.PlayerState.PLAYING && st !== YT.PlayerState.BUFFERING) ytPlayer.playVideo();
}
setInterval(() => S.stage.mode === 'yt' && syncYt(), 3000);

// İlerleme çubuğu: sürükleyince herkesin videosu aynı yere gider
let ytDragging = false;
function updateYtSeek() {
  const bar = $('#yt-seek');
  const dur = ytReady ? ytPlayer?.getDuration?.() || 0 : 0;
  bar.classList.toggle('hidden', !(S.stage.mode === 'yt' && S.yt?.current && dur > 0));
  if (!dur || ytDragging || !S.yt?.current) return;
  const cur = Math.min(dur, ytTarget());
  const r = $('#yt-range');
  r.max = Math.floor(dur);
  r.value = Math.floor(cur);
  $('#yt-cur').textContent = fmtTime(cur);
  $('#yt-dur').textContent = fmtTime(dur);
}
setInterval(updateYtSeek, 500);
$('#yt-range').addEventListener('input', (e) => {
  ytDragging = true;
  $('#yt-cur').textContent = fmtTime(Number(e.target.value));
});
$('#yt-range').addEventListener('change', (e) => {
  S.socket?.emit('yt-control', { action: 'seek', t: Number(e.target.value) });
  setTimeout(() => (ytDragging = false), 600);
});

$('#yt-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const url = $('#yt-url').value.trim();
  if (!url) return;
  S.socket.emit('yt-add', { url }, (r) => {
    if (r?.error) return toast(r.error);
    $('#yt-url').value = '';
  });
});

/* ---------------- Pomodoro ---------------- */
function onPomo({ channel, state }) {
  if (channel && channel !== S.myVoice) return;
  const prev = S.pomo?.phase;
  S.pomo = state;
  if (state) S.pomoOffset = state.now - Date.now();
  const phase = state?.phase;
  if (phase === 'work' && prev !== 'work') {
    if (!S.muted) {
      S.muted = true;
      S.pomoMuted = true;
      applyMute();
    }
    beep(500, 0.3);
    toast(`🍅 Çalışma zamanı! (${state.work} dk) Mikrofonlar kapatıldı.`, 5000);
  } else if (phase !== 'work' && prev === 'work' && S.pomoMuted) {
    S.muted = false;
    S.pomoMuted = false;
    applyMute();
    if (phase === 'break') {
      beep(800, 0.3);
      toast(`☕ Mola! (${state.brk} dk) Mikrofonlar açıldı, sohbet edebilirsiniz.`, 5000);
    }
  }
  renderPomo();
  renderVoiceChannels();
}

function renderPomo() {
  const bar = $('#pomo-bar');
  const s = S.pomo;
  if (!s) return bar.classList.add('hidden');
  bar.classList.remove('hidden');
  bar.className = 'pomo-bar ' + s.phase;
  const left = (s.endsAt - (Date.now() + S.pomoOffset)) / 1000;
  bar.replaceChildren(
    el('span', null, `${s.phase === 'work' ? '🍅 Çalışma' : '☕ Mola'} ${fmtTime(left)} · Tur ${s.round}`),
    button('⏹ Bitir', () => S.socket.emit('pomo-stop'), ''),
  );
}
setInterval(() => S.pomo && renderPomo(), 1000);

$('#pomo-btn').onclick = () => {
  if (!S.myVoice) return toast('Önce bir ses odasına gir.');
  if (S.pomo) {
    return openDialog('🍅 Pomodoro', [el('p', 'hint', 'Odada bir sayaç çalışıyor. Bitirmek ister misin?')], [
      { label: 'Devam', onClick: () => closeDialog() },
      { label: 'Bitir', primary: true, onClick: () => { S.socket.emit('pomo-stop'); closeDialog(); } },
    ]);
  }
  let work = 25, brk = 5;
  const chips = el('div', 'chips');
  for (const [w, b] of [[25, 5], [50, 10], [15, 3], [90, 15]]) {
    const c = button(`${w} dk çalış · ${b} dk mola`, () => {
      work = w;
      brk = b;
      chips.querySelectorAll('.chip').forEach((x) => x.classList.toggle('on', x === c));
    });
    if (w === 25) c.classList.add('on');
    chips.appendChild(c);
  }
  openDialog('🍅 Ortak çalışma (Pomodoro)', [
    chips,
    el('p', 'hint', 'Odadaki herkes için aynı sayaç başlar. Çalışma süresinde herkesin mikrofonu otomatik kapanır, molada açılır.'),
  ], [
    { label: 'Vazgeç', onClick: () => closeDialog() },
    { label: 'Başlat', primary: true, onClick: () => { S.socket.emit('pomo-start', { work, brk }); closeDialog(); } },
  ]);
};

/* ---------------- Son 30 saniye klip ---------------- */
// Odadaki tüm sesleri (sen + arkadaşların) sürekli son 30 saniyelik bir halkada tutar
const clip = { node: null, mix: null, sink: null, buf: null, pos: 0, filled: false, rate: 48000 };
function startClip() {
  if (clip.node) return;
  try {
    const ctx = audioCtx();
    clip.rate = ctx.sampleRate;
    clip.buf = new Float32Array(Math.round(clip.rate * CLIP_SECONDS));
    clip.pos = 0;
    clip.filled = false;
    clip.mix = ctx.createGain();
    clip.node = ctx.createScriptProcessor(4096, 1, 1);
    clip.sink = ctx.createGain();
    clip.sink.gain.value = 0;
    clip.node.onaudioprocess = (e) => {
      const input = e.inputBuffer.getChannelData(0);
      for (let i = 0; i < input.length; i++) {
        clip.buf[clip.pos++] = input[i];
        if (clip.pos >= clip.buf.length) { clip.pos = 0; clip.filled = true; }
      }
    };
    clip.mix.connect(clip.node);
    clip.node.connect(clip.sink).connect(ctx.destination);
    if (srcNode) srcNode.connect(clip.mix);
    for (const p of S.peers.values()) clipAddPeer(p);
  } catch (err) {
    console.warn('clip', err);
  }
}
function stopClip() {
  try {
    clip.node?.disconnect();
    clip.mix?.disconnect();
    clip.sink?.disconnect();
  } catch {}
  clip.node = clip.mix = clip.sink = null;
}
function clipAddPeer(p) {
  if (!clip.mix || !p.micStream || p.clipSrc) return;
  try {
    p.clipSrc = audioCtx().createMediaStreamSource(p.micStream);
    p.clipSrc.connect(clip.mix);
  } catch {}
}

function encodeWav(samples, rate) {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  v.setUint32(4, 36 + samples.length * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buf], { type: 'audio/wav' });
}

async function takeClip() {
  if (!S.myVoice || !clip.buf) return toast('Klip almak için bir ses odasında olmalısın.');
  // Halkayı doğru sıraya diz
  const ordered = new Float32Array(clip.filled ? clip.buf.length : clip.pos);
  if (clip.filled) {
    ordered.set(clip.buf.subarray(clip.pos));
    ordered.set(clip.buf.subarray(0, clip.pos), clip.buf.length - clip.pos);
  } else ordered.set(clip.buf.subarray(0, clip.pos));
  if (ordered.length < clip.rate) return toast('Klip için henüz yeterli ses yok.');
  // 16 kHz'e indir (dosya küçük olsun)
  const outRate = 16000;
  const ratio = clip.rate / outRate;
  const out = new Float32Array(Math.floor(ordered.length / ratio));
  for (let i = 0; i < out.length; i++) out[i] = ordered[Math.floor(i * ratio)];
  const time = new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }).replace(':', '.');
  const name = `klip ${chName(S.myVoice)} ${time}.wav`;
  const target = S.view.type === 'channel' ? S.view.id : 'klipler';
  toast('🎬 Klip hazırlanıyor…', 20000);
  try {
    const f = await uploadBlob(encodeWav(out, outRate), name);
    sendMessage(`🎬 ${S.myName} son ${Math.round(out.length / outRate)} saniyeyi klipledi!`, f, target);
    toast(`🎬 Klip #${chName(target)} kanalına gönderildi.`);
    beep(1200, 0.1);
  } catch (err) {
    toast('Klip gönderilemedi: ' + err.message);
  }
}
$('#clip-btn').onclick = takeClip;

/* ---------------- Sustur / Sağırlaştır ---------------- */
function applyMute() {
  S.stream?.getAudioTracks().forEach((t) => (t.enabled = !S.muted && !S.deafened));
  for (const p of S.peers.values()) applyPeerAudio(p);
  updateButtons();
  sendState();
}
function sendState() {
  S.socket?.emit('state', { muted: S.muted, deafened: S.deafened });
}
function updateButtons() {
  $('#mute-btn').classList.toggle('off', S.muted || S.deafened);
  $('#deafen-btn').classList.toggle('off', S.deafened);
}
function toggleMute() {
  if (S.deafened) {
    S.deafened = false;
    S.muted = false;
  } else S.muted = !S.muted;
  S.pomoMuted = false;
  beep(S.muted ? 300 : 600, 0.08);
  applyMute();
}
function toggleDeafen() {
  S.deafened = !S.deafened;
  beep(S.deafened ? 250 : 650, 0.08);
  applyMute();
}
$('#mute-btn').onclick = toggleMute;
$('#deafen-btn').onclick = toggleDeafen;
desktop?.onHotkey((name) => {
  if (name === 'toggle-mute') toggleMute();
  else if (name === 'toggle-deafen') toggleDeafen();
  else if (name === 'clip') takeClip();
});

/* ---------------- Tema ---------------- */
const THEMES = [
  { id: 'fun', name: '🎈 Eğlenceli', colors: ['#fde2f3', '#e7e3ff', '#7c5cff', '#ff7eb6'] },
  { id: 'serious', name: '💼 Ciddi', colors: ['#eef1f5', '#ffffff', '#2563eb', '#1f2937'] },
  { id: 'dark', name: '🌙 Karanlık', colors: ['#17151f', '#2d2b38', '#8b7bff', '#ff7eb6'] },
  { id: 'light', name: '☀️ Aydınlık', colors: ['#f6f7fb', '#ffffff', '#5b6cff', '#23262f'] },
  { id: 'glass', name: '🫧 Cam', colors: ['#060a14', '#16243a', '#5ec8ff', '#3ee0c0'] },
  { id: 'edge', name: '◼️ Keskin Gece', colors: ['#07080b', '#181c25', '#00d4ff', '#ff2e88'] },
  { id: 'brutal', name: '⬜ Keskin Beyaz', colors: ['#f2efe6', '#ffe14d', '#ff4d00', '#111111'] },
  { id: 'terminal', name: '🟩 Terminal', colors: ['#000000', '#0a140a', '#39ff14', '#1d3d1a'] },
  // Renk paletleri: baskın renk + ikincil renk + küçük ama güçlü bir vurgu
  { id: 'pal-l-sky', name: '🩵 Gökyüzü', colors: ['#0593C6', '#FCFFFF', '#D83995'] },
  { id: 'pal-d-coffee', name: '☕ Kahve', colors: ['#C48B67', '#693822', '#FE4D03'] },
  { id: 'pal-d-midnight', name: '🌌 Gece Yarısı', colors: ['#010511', '#0046DE', '#FEB192'] },
  { id: 'pal-d-navy', name: '⚓ Lacivert', colors: ['#03203D', '#639CC5', '#EB2F33'] },
  { id: 'pal-l-sand', name: '🍉 Karpuz', colors: ['#F0E5DB', '#474329', '#FC75B4'] },
  { id: 'pal-l-flamingo', name: '🦩 Flamingo', colors: ['#FAC7E1', '#A5467C', '#004AFD'] },
  { id: 'pal-d-forest', name: '🌲 Orman', colors: ['#012B1D', '#01B36C', '#FEB192'] },
  { id: 'pal-d-cherry', name: '🍒 Kiraz', colors: ['#6D0317', '#E52150', '#F4EB06'] },
  { id: 'pal-d-galaxy', name: '🪐 Galaksi', colors: ['#04183B', '#2C92E5', '#ED1F9E'] },
];
function applyTheme(id) {
  if (!THEMES.some((t) => t.id === id)) id = 'fun';
  if (id === 'fun') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = id;
  localStorage.setItem('theme', id);
  renderThemePicker();
  $('#glass-row').classList.toggle('hidden', id !== 'glass');
}
// Cam saydamlığı: yükseldikçe paneller daha şeffaf ve daha az bulanık olur (arkadaki ışıklar daha net görünür)
function applyGlass(v) {
  v = Math.max(0, Math.min(100, Number(v)));
  const t = v / 100;
  const r = document.documentElement.style;
  r.setProperty('--glass-a', (0.16 * (1 - t) + 0.01).toFixed(3));
  r.setProperty('--glass-blur', Math.round(26 - 20 * t) + 'px');
  $('#glass-val').textContent = '%' + v;
  $('#glass-level').value = v;
  localStorage.setItem('glass', String(v));
}
applyGlass(localStorage.getItem('glass') ?? 70);
$('#glass-level').oninput = (e) => applyGlass(e.target.value);
$('#glass-row').classList.toggle('hidden', (localStorage.getItem('theme') || 'glass') !== 'glass');
function renderThemePicker() {
  const cur = localStorage.getItem('theme') || 'glass'; // ilk açan herkes cam temasıyla karşılaşır
  $('#theme-picker').replaceChildren();
  $('#pal-picker').replaceChildren();
  for (const t of THEMES) {
    const box = t.id.startsWith('pal-') ? $('#pal-picker') : $('#theme-picker');
    const b = button('', () => applyTheme(t.id), 'theme-opt' + (t.id === cur ? ' on' : ''), t.name);
    const sw = el('div', 'theme-swatch');
    for (const c of t.colors) {
      const s = el('span');
      s.style.background = c;
      sw.appendChild(s);
    }
    b.append(sw, el('span', null, t.name));
    box.appendChild(b);
  }
}
renderThemePicker();

/* ---------------- Ayarlar ---------------- */
async function fillDevices() {
  const devices = await navigator.mediaDevices.enumerateDevices();
  const fill = (sel, kind, current) => {
    sel.replaceChildren();
    const def = el('option', null, 'Varsayılan');
    def.value = '';
    sel.appendChild(def);
    devices
      .filter((d) => d.kind === kind && d.deviceId !== 'default' && d.deviceId !== 'communications')
      .forEach((d, i) => {
        const base = { audioinput: 'Mikrofon', audiooutput: 'Hoparlör', videoinput: 'Kamera' }[kind];
        const tag = kind === 'videoinput' && VIRTUAL_CAM.test(d.label) ? ' (telefon/sanal)' : '';
        const o = el('option', null, (d.label || `${base} ${i + 1}`) + tag);
        o.value = d.deviceId;
        sel.appendChild(o);
      });
    sel.value = current;
    if (sel.value !== current) sel.value = '';
  };
  fill($('#mic-select'), 'audioinput', S.micId);
  fill($('#speaker-select'), 'audiooutput', S.speakerId);
  fill($('#cam-select'), 'videoinput', S.camId);
}

$('#settings-btn').onclick = async () => {
  S.settingsOpen = true;
  $('#settings').classList.remove('hidden');
  renderBlocked();
  if (typeof renderAdminBox === 'function') renderAdminBox();
  $('#noise-check').checked = S.noise;
  $('#game-check').checked = S.shareGame;
  try {
    await ensureMic(); // cihaz adlarını görmek ve seviye göstergesi için
  } catch (err) {
    toast('Mikrofona erişilemedi: ' + micErrorText(err), 12000);
  }
  fillDevices();
};
$('#settings-close').onclick = () => {
  S.settingsOpen = false;
  $('#settings').classList.add('hidden');
  if (!S.myVoice) releaseMic();
};
$('#mic-select').onchange = (e) => {
  S.micId = e.target.value;
  localStorage.setItem('micId', S.micId);
  restartMic().catch((err) => toast('Mikrofon değiştirilemedi: ' + micErrorText(err)));
};
$('#cam-select').onchange = (e) => {
  S.camId = e.target.value;
  localStorage.setItem('camId', S.camId);
  restartCam().catch((err) => toast('Kamera değiştirilemedi: ' + camErrorText(err)));
};
$('#speaker-select').onchange = (e) => {
  S.speakerId = e.target.value;
  localStorage.setItem('speakerId', S.speakerId);
  for (const p of S.peers.values()) applyPeerAudio(p);
};
function levelSlider(input, label, key, apply) {
  const show = () => (label.textContent = '%' + input.value);
  input.value = Math.round(S[key] * 100);
  show();
  input.oninput = () => {
    S[key] = input.value / 100;
    localStorage.setItem(key, input.value);
    show();
    apply();
  };
}
levelSlider($('#in-vol'), $('#in-vol-val'), 'inVol', () => {
  if (sendGain) sendGain.gain.value = S.inVol;
});
levelSlider($('#out-vol'), $('#out-vol-val'), 'outVol', () => {
  for (const p of S.peers.values()) applyPeerAudio(p);
});

$('#game-check').onchange = (e) => {
  S.shareGame = e.target.checked;
  localStorage.setItem('shareGame', S.shareGame ? '1' : '0');
  sendGame();
};
$('#noise-check').onchange = (e) => {
  S.noise = e.target.checked;
  localStorage.setItem('noise', S.noise ? '1' : '0');
  restartMic().catch(() => {});
};
$('#logout-btn').onclick = () => {
  leaveVoice();
  S.settingsOpen = false;
  releaseMic();
  S.socket?.close();
  S.socket = null;
  $('#settings').classList.add('hidden');
  $('#main').classList.add('hidden');
  $('#login').classList.remove('hidden');
};
