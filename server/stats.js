// Kullanım istatistikleri (sadece admin görür):
// - Girişler: kim, hangi isimle, hangi IP'den, ne zaman girdi/çıktı
// - Günlük kullanım: çevrimiçi süre, seste geçen süre, mesaj sayısı, oynanan oyunlar
// - IP'ler: aynı IP'den hangi isimlerle girildi
// store.js ile diske ya da Upstash'e kaydedilir. Son 30 gün ve son 500 giriş tutulur.
const createStore = require('./store');

const KEEP_DAYS = 30;
const KEEP_SESSIONS = 500;
const TICK = 60 * 1000; // her dakika süreleri ekle

// Gün anahtarı Türkiye saatine göre (UTC+3)
const dayKey = (t = Date.now()) => new Date(t + 3 * 3600 * 1000).toISOString().slice(0, 10);
const lower = (n) => String(n).trim().toLocaleLowerCase('tr');

module.exports = function setupStats({ file, users }) {
  const store = createStore(file);
  let data = { days: {}, sessions: [], ips: {} };
  const ready = store.load().then((d) => {
    if (d && typeof d === 'object') data = { days: d.days || {}, sessions: d.sessions || [], ips: d.ips || {} };
  });
  let saveTimer = null;
  const save = () => { saveTimer ||= setTimeout(() => { saveTimer = null; store.save(data); }, 5000); };
  // Sunucu kapanırken bekleyen kaydı hemen yaz
  require('./shutdown')(async () => {
    if (!saveTimer) return;
    clearTimeout(saveTimer);
    saveTimer = null;
    await store.save(data);
  });

  function day(name) {
    const d = (data.days[dayKey()] ||= {});
    return (d[lower(name)] ||= { name, online: 0, voice: 0, msgs: 0, games: {} });
  }

  function join(u) {
    const s = { id: u.id, name: u.name, ip: u.ip, start: Date.now(), end: null };
    data.sessions.push(s);
    if (data.sessions.length > KEEP_SESSIONS) data.sessions.splice(0, data.sessions.length - KEEP_SESSIONS);
    const ip = (data.ips[u.ip] ||= { names: [], first: Date.now(), last: 0, count: 0 });
    if (!ip.names.includes(u.name)) ip.names.push(u.name);
    ip.last = Date.now();
    ip.count++;
    day(u.name);
    save();
  }
  function leave(u) {
    const s = [...data.sessions].reverse().find((x) => x.id === u.id && !x.end);
    if (s) s.end = Date.now();
    save();
  }
  function message(u) {
    day(u.name).msgs++;
    save();
  }

  // Her dakika: çevrimiçi olanların süresine 1 dakika ekle
  setInterval(() => {
    const sec = TICK / 1000;
    const seen = new Set();
    for (const u of users.values()) {
      if (seen.has(lower(u.name))) continue; // aynı kişi iki pencereyle girdiyse bir kez say
      seen.add(lower(u.name));
      const r = day(u.name);
      r.online += sec;
      if (u.voice) r.voice += sec;
      if (u.game) r.games[u.game.name] = (r.games[u.game.name] || 0) + sec;
    }
    // Eski günleri ve IP kayıtlarını temizle
    const oldest = dayKey(Date.now() - KEEP_DAYS * 86400000);
    for (const k of Object.keys(data.days)) if (k < oldest) delete data.days[k];
    for (const [ip, v] of Object.entries(data.ips)) if (v.last < Date.now() - KEEP_DAYS * 86400000) delete data.ips[ip];
    if (users.size) save();
  }, TICK);

  // Admin paneli için özet
  function report() {
    const now = Date.now();
    const active = [...users.values()].map((u) => ({
      name: u.name, ip: u.ip, since: u.since, voice: u.voice, game: u.game, muted: u.muted, admin: !!u.admin,
    }));
    const days = Object.keys(data.days).sort().reverse().slice(0, 14).map((k) => ({
      day: k,
      people: Object.values(data.days[k]).sort((a, b) => b.online - a.online),
    }));
    const ips = Object.entries(data.ips)
      .map(([ip, v]) => ({ ip, ...v }))
      .sort((a, b) => b.last - a.last);
    return { now, today: dayKey(now), active, days, sessions: data.sessions.slice(-200).reverse(), ips };
  }

  return { ready, join, leave, message, report };
};
