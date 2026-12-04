// Admin yetkileri: şifreyle giriş, para verme/alma, atma, yasaklama, mesaj silme, duyuru.
// Şifre: sunucuda ADMIN_PASSWORD ortam değişkeni varsa o geçerli (canlı sunucu için).
// Yoksa ilk kez "admin şifresi belirle" diyen kişinin şifresi kaydedilir (admin.json, şifrenin kendisi değil özeti).
const crypto = require('crypto');
const createStore = require('./store');
const { setCustom } = require('./profanity');

module.exports = function setupAdmin({ io, users, history, wallet, file, stats, broadcastUsers, cleanText, pushMessage, newMessage, wipeData }) {
  const store = createStore(file);
  let data = { salt: null, hash: null, tokens: [], banned: [] };
  const ready = store.load().then((d) => {
    if (d && typeof d === 'object') data = { ...data, ...d };
    setCustom(data.words);
  });
  const save = () => store.save(data);
  const ENV = process.env.ADMIN_PASSWORD || '';
  const configured = () => !!ENV || !!data.hash;
  // Canlı sunucuda (Render) şifre sadece ADMIN_PASSWORD ayarından gelir: ilk gelen kendini admin yapamasın
  const canSetup = () => !configured() && !process.env.RENDER;
  const hashOf = (pw, salt) => crypto.scryptSync(String(pw), salt, 32).toString('hex');
  const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
  function check(pw) {
    if (ENV) return same(crypto.createHash('sha256').update(String(pw)).digest('hex'), crypto.createHash('sha256').update(ENV).digest('hex'));
    return !!data.hash && same(hashOf(pw, data.salt), data.hash);
  }
  function newToken() {
    const t = crypto.randomBytes(24).toString('hex');
    data.tokens = [...data.tokens.slice(-9), t]; // en fazla 10 cihaz hatırlanır
    save();
    return t;
  }
  const lower = (n) => String(n).trim().toLocaleLowerCase('tr');
  const isBanned = (name) => data.banned.includes(lower(name));
  const REPENT_DEFAULT = 'Ben bir günahkarım Allahım affet beni affet';
  const repentText = () => data.repent || REPENT_DEFAULT;

  // İsim sahipliği: bir isimle ilk giren bilgisayarın cihaz kodu o ismin sahibi olur.
  // Başka bilgisayar aynı isimle giremez (parası, mesajları, oyunları o kişide kalsın).
  // Kişi bilgisayar değiştirirse admin panelden kilidi açılır; sonra ilk giren bilgisayar yeni sahip olur.
  // Cihaz kodu göndermeyen eski sürüm ('?'): sahipsiz isimle girebilir ama ismi sahiplenemez.
  function claimName(name, device) {
    const owners = (data.owners ||= {});
    const o = owners[lower(name)];
    if (o) return o.device === device;
    if (device !== '?') {
      owners[lower(name)] = { name, device, since: Date.now() };
      save();
    }
    return true;
  }

  // Giriş kontrolü:
  // - Giriş şifresi (data.joinPass): bilinmeyen bir bilgisayar ilk girişte şifreyi bilmeli
  // - Admin onayı (data.approval): bilinmeyen bilgisayar, admin onaylayana kadar giremez
  // Bir kez giren bilgisayar "bilinen" (data.approved) olur; şifre değişse de tekrar sorulmaz.
  // Reddedilen bilgisayar (data.rejected) isim değiştirse de giremez.
  const known = () => (data.approved ||= {});
  function approve(device, name) {
    if (!device || device === '?') return;
    known()[device] ||= { name, since: Date.now() };
    if (data.pending?.[device]) delete data.pending[device];
  }
  // Özellik ilk açıldığında şimdiye kadar giren herkesin bilgisayarı bilinen sayılır
  function approveEveryoneKnown() {
    for (const o of Object.values(data.owners || {})) approve(o.device, o.name);
    for (const d of stats.report().devices || []) approve(d.device, d.names?.[0] || '?');
    for (const u of users.values()) approve(u.device, u.name);
  }
  function gate({ name, device, ip, pass, token }) {
    const isAdminDevice = typeof token === 'string' && data.tokens.includes(token);
    if (device !== '?' && (data.rejected || []).includes(device) && !isAdminDevice) {
      return { kind: 'kicked', msg: 'Bu bilgisayarın girişi admin tarafından engellendi.' };
    }
    const isKnown = device !== '?' && !!known()[device];
    if (isAdminDevice || isKnown) {
      approve(device, name);
      return null;
    }
    if (data.joinPass && String(pass || '') !== data.joinPass) {
      return { kind: 'need-pass', msg: pass ? 'Giriş şifresi yanlış.' : 'Bu sunucuya girmek için giriş şifresi gerekiyor.' };
    }
    if (data.approval) {
      if (device === '?') return { kind: 'kicked', msg: 'Uygulamanı güncellemen gerekiyor.' };
      const isNew = !data.pending?.[device];
      (data.pending ||= {})[device] = { name, ip, ts: Date.now() };
      save();
      // Çevrimiçi adminlere haber ver
      if (isNew) for (const u of users.values()) if (u.admin) io.to(u.id).emit('admin-pending', name);
      return { kind: 'pending', msg: 'Admin onayı bekleniyor. Onaylanınca otomatik gireceksin, bu ekranı açık bırak.' };
    }
    approve(device, name);
    save();
    return null;
  }
  // Onayı kaldırılan / engellenen bilgisayar şu an içerdeyse çıkar
  function kickDevice(device, reason) {
    for (const u of [...users.values()]) {
      if (u.device !== device) continue;
      io.to(u.id).emit('kicked', reason);
      io.sockets.sockets.get(u.id)?.disconnect(true);
    }
  }

  function makeAdmin(u, socket) {
    u.admin = true;
    broadcastUsers();
  }

  // Admin işlemleri
  function action(u, d, socket) {
    const name = cleanText(d.name, 24);
    switch (d.action) {
      case 'money': {
        const amount = Math.floor(Number(d.amount));
        if (!name || !Number.isFinite(amount) || !amount) return { error: 'Geçersiz miktar.' };
        const cur = wallet.get(name).balance;
        const r = wallet.set(name, cur + amount);
        io.emit('casino-news', `👑 Admin ${name} kişisine ${amount > 0 ? '+' : ''}${amount.toLocaleString('tr')} ₺ ${amount > 0 ? 'verdi' : 'aldı'}.`);
        return { ok: true, balance: r.balance };
      }
      case 'set': {
        const v = Math.floor(Number(d.value));
        if (!name || !Number.isFinite(v) || v < 0) return { error: 'Geçersiz miktar.' };
        return { ok: true, balance: wallet.set(name, v).balance };
      }
      case 'reset-all':
        wallet.resetAll();
        io.emit('casino-news', `👑 Admin herkesin parasını ${wallet.START.toLocaleString('tr')} ₺'ye sıfırladı.`);
        return { ok: true };
      case 'kick':
      case 'ban': {
        const targets = [...users.values()].filter((x) => lower(x.name) === lower(name));
        if (d.action === 'ban') {
          if (lower(name) === lower(u.name)) return { error: 'Kendini yasaklayamazsın 🙂' };
          if (!isBanned(name)) data.banned.push(lower(name));
          save();
        } else if (!targets.length) return { error: 'Bu kişi şu an çevrimiçi değil.' };
        for (const t of targets) {
          io.to(t.id).emit('kicked', d.action === 'ban' ? 'Admin seni sunucudan yasakladı.' : 'Admin seni sunucudan attı.');
          io.sockets.sockets.get(t.id)?.disconnect(true);
        }
        return { ok: true };
      }
      case 'unban':
        data.banned = data.banned.filter((n) => n !== lower(name));
        save();
        return { ok: true };
      case 'delete': {
        const list = history[d.channel];
        const i = list ? list.findIndex((m) => m.id === d.msgId) : -1;
        if (i < 0) return { error: 'Mesaj bulunamadı.' };
        list.splice(i, 1);
        io.emit('msg-delete', { channel: d.channel, id: d.msgId });
        return { ok: true };
      }
      case 'clear': {
        if (!history[d.channel]) return { error: 'Kanal bulunamadı.' };
        history[d.channel] = [];
        io.emit('channel-clear', d.channel);
        return { ok: true };
      }
      case 'announce': {
        const text = cleanText(d.text, 200);
        if (!text) return { error: 'Duyuru boş olamaz.' };
        // #genel'e kalıcı duyuru mesajı olarak düşer (sonradan gelen de görür) + o an bağlı olanlara bildirim
        pushMessage('genel', newMessage(u, 'genel', { text, announce: true }));
        io.emit('announce', { text, by: u.name });
        return { ok: true };
      }
      // Küfür yazılınca mesajın yerine geçecek cümle (boş bırakılırsa varsayılana döner)
      case 'repent': {
        const text = cleanText(d.text, 200);
        data.repent = text || null;
        save();
        return { ok: true, repent: repentText() };
      }
      // Panelden eklenen yasaklı kelimeler
      case 'word-add':
      case 'word-remove': {
        const w = String(d.word || '').trim().toLocaleLowerCase('tr').slice(0, 40);
        if (!w) return { error: 'Kelime boş olamaz.' };
        const list = data.words || [];
        data.words = d.action === 'word-add' ? [...new Set([...list, w])] : list.filter((x) => x !== w);
        setCustom(data.words);
        save();
        return { ok: true, words: data.words };
      }
      case 'stats':
        return { ok: true, ...stats.report(), owners: Object.values(data.owners || {}).sort((a, b) => b.since - a.since) };
      case 'release': {
        if (!data.owners?.[lower(name)]) return { error: 'Bu ismin kilidi yok.' };
        delete data.owners[lower(name)];
        save();
        return { ok: true };
      }
      // Her şeyi sil: seçilen kısımlar (mesajlar, giriş kayıtları, isim kilitleri, para tablosu)
      case 'wipe': {
        const p = d.parts || {};
        if (!p.messages && !p.logins && !p.owners && !p.money) return { error: 'Silinecek bir şey seçilmedi.' };
        if (p.owners) {
          data.owners = {};
          save();
        }
        return wipeData({ messages: !!p.messages, logins: !!p.logins, money: !!p.money }).then(() => ({ ok: true }), (e) => ({ error: 'Silinemedi: ' + e.message }));
      }
      // Giriş kontrolü ayarları: giriş şifresi ve admin onayı
      case 'gate-set': {
        if ('pass' in d) {
          const p = String(d.pass || '').trim().slice(0, 40);
          if (p && p.length < 3) return { error: 'Şifre en az 3 karakter olmalı.' };
          if (p && !data.joinPass) approveEveryoneKnown();
          data.joinPass = p || null;
        }
        if ('approval' in d) {
          if (d.approval && !data.approval) approveEveryoneKnown();
          data.approval = !!d.approval;
        }
        save();
        return { ok: true };
      }
      case 'approve':
      case 'reject':
      case 'unapprove':
      case 'unreject': {
        const dev = String(d.device || '');
        if (!/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(dev)) return { error: 'Geçersiz cihaz.' };
        const who = data.pending?.[dev]?.name || data.approved?.[dev]?.name || dev;
        if (d.action === 'approve') {
          approve(dev, who);
          data.rejected = (data.rejected || []).filter((x) => x !== dev);
        } else if (d.action === 'reject') {
          if (users.get(socket.id)?.device === dev) return { error: 'Kendi bilgisayarını engelleyemezsin 🙂' };
          if (data.pending?.[dev]) delete data.pending[dev];
          if (data.approved?.[dev]) delete data.approved[dev];
          if (!(data.rejected ||= []).includes(dev)) data.rejected.push(dev);
          kickDevice(dev, 'Bu bilgisayarın girişi admin tarafından engellendi.');
        } else if (d.action === 'unapprove') {
          if (users.get(socket.id)?.device === dev) return { error: 'Kendi bilgisayarının onayını kaldıramazsın 🙂' };
          if (data.approved?.[dev]) delete data.approved[dev];
          if (data.approval || data.joinPass) kickDevice(dev, 'Admin bu bilgisayarın onayını kaldırdı.');
        } else {
          data.rejected = (data.rejected || []).filter((x) => x !== dev);
        }
        save();
        return { ok: true };
      }
      case 'info':
        return { ok: true, gate: {
          pass: data.joinPass || '', approval: !!data.approval,
          pending: Object.entries(data.pending || {}).map(([device, v]) => ({ device, ...v })).sort((a, b) => b.ts - a.ts),
          approved: Object.entries(data.approved || {}).map(([device, v]) => ({ device, ...v })).sort((a, b) => b.since - a.since),
          rejected: (data.rejected || []).map((device) => ({ device, name: data.approved?.[device]?.name || '' })),
        }, players: wallet.all(), banned: data.banned, online: [...users.values()].map((x) => x.name), repent: repentText(), repentDefault: REPENT_DEFAULT, words: data.words || [] };
      default:
        return { error: 'Bilinmeyen işlem.' };
    }
  }

  return {
    ready,
    isBanned,
    claimName,
    gate,
    repentText,
    register(socket, me) {
      const reply = (ack, r) => typeof ack === 'function' && ack(r);
      socket.on('admin-status', (ack) => reply(ack, { configured: configured(), canSetup: canSetup() }));
      socket.on('admin-login', ({ password, setup } = {}, ack) => {
        const u = me();
        if (!u) return;
        password = String(password || '');
        if (setup) {
          if (configured()) return reply(ack, { error: 'Admin şifresi zaten belirlenmiş.' });
          if (!canSetup()) return reply(ack, { error: 'Admin şifresi sunucu ayarlarından (ADMIN_PASSWORD) belirlenir.' });
          if (password.length < 4) return reply(ack, { error: 'Şifre en az 4 karakter olmalı.' });
          data.salt = crypto.randomBytes(16).toString('hex');
          data.hash = hashOf(password, data.salt);
          save();
        } else if (!check(password)) {
          return reply(ack, { error: 'Şifre yanlış.' });
        }
        makeAdmin(u, socket);
        reply(ack, { ok: true, token: newToken() });
      });
      // Bu cihaz daha önce giriş yaptıysa şifre sormadan admin olsun
      socket.on('admin-token', (token, ack) => {
        const u = me();
        if (!u || typeof token !== 'string' || !data.tokens.includes(token)) return reply(ack, { error: 'Oturum geçersiz.' });
        makeAdmin(u, socket);
        reply(ack, { ok: true });
      });
      socket.on('admin-logout', (token) => {
        const u = me();
        data.tokens = data.tokens.filter((t) => t !== token);
        save();
        if (u) {
          u.admin = false;
          broadcastUsers();
        }
      });
      socket.on('admin', (d, ack) => {
        const u = me();
        if (!u || !u.admin) return reply(ack, { error: 'Bunun için admin olmalısın.' });
        Promise.resolve(action(u, d || {}, socket)).then((r) => reply(ack, r));
      });
    },
  };
};
