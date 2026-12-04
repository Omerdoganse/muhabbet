'use strict';
// Admin: şifreyle giriş, admin paneli (para ver/al, at, yasakla, duyuru, kanal temizle), mesaj silme.
// Asıl yetki kontrolü sunucuda; burası sadece düğmeleri gösterir.

S.isAdmin = false;
const adminTokenKey = () => 'adminToken';
const adminEmit = (data) => new Promise((res) => {
  const t = setTimeout(() => res({ error: 'Sunucu cevap vermedi.' }), 5000);
  S.socket.emit('admin', data, (r) => { clearTimeout(t); res(r || {}); });
});
function setAdmin(on) {
  if (S.isAdmin === on) return;
  S.isAdmin = on;
  $('#admin-btn').classList.toggle('hidden', !on); // üst bardaki 👑 panel düğmesi
  if (!on) closeAdminPanel();
  renderMessages(); // silme düğmeleri görünsün / kaybolsun
  if (!$('#settings').classList.contains('hidden')) renderAdminBox();
}

// renderer.js bağlanınca çağırır
function adminAttach(socket) {
  // Bu cihaz daha önce admin girişi yaptıysa otomatik admin ol
  socket.on('init', () => {
    const token = localStorage.getItem(adminTokenKey());
    if (!token) return setAdmin(false);
    socket.emit('admin-token', token, (r) => {
      if (r?.ok) setAdmin(true);
      else {
        localStorage.removeItem(adminTokenKey());
        setAdmin(false);
      }
    });
  });
  socket.on('msg-delete', ({ channel, id }) => {
    const list = S.history[channel];
    const i = list ? list.findIndex((m) => m.id === id) : -1;
    if (i < 0) return;
    list.splice(i, 1);
    if (viewKey(S.view) === 'c:' + channel) renderMessages();
  });
  socket.on('channel-clear', (channel) => {
    S.history[channel] = [];
    if (viewKey(S.view) === 'c:' + channel) renderMessages();
  });
  socket.on('announce', ({ text, by }) => {
    toast(`📢 ${by}: ${text}`, 8000);
    beep(660, 0.12);
  });
  // Onay bekleyen biri var (sadece adminlere gelir)
  socket.on('admin-pending', (name) => {
    toast('🚪 ' + name + ' girmek istiyor. Admin paneli > Giriş kontrolü kısmından onayla ya da engelle.', 8000);
    beep(520, 0.12);
    if (!$('#admin-panel').classList.contains('hidden')) refreshAdminPanel();
  });
  socket.on('kicked', (reason) => {
    socket.io.opts.reconnection = false;
    leaveVoice();
    releaseMic();
    socket.close();
    S.socket = null;
    $('#settings').classList.add('hidden');
    $('#casino')?.classList.add('hidden');
    closeAdminPanel();
    closeDialog();
    $('#main').classList.add('hidden');
    $('#login').classList.remove('hidden');
    $('#login-error').textContent = '⛔ ' + reason;
  });
}

// Her mesajın yanında 🗑 (sadece admin görür)
function adminDeleteBtn(msg) {
  const b = button('🗑', async (e) => {
    e.stopPropagation();
    const r = await adminEmit({ action: 'delete', channel: msg.channel, msgId: msg.id });
    if (r.error) toast(r.error);
  }, 'msg-del', 'Mesajı herkesten sil (admin)');
  return b;
}

/* ---------------- Ayarlardaki admin bölümü ---------------- */
function renderAdminBox() {
  const box = $('#admin-box');
  box.replaceChildren();
  if (S.isAdmin) {
    box.append(
      button('👑 Admin paneli', () => { $('#settings-close').click(); openAdminPanel(); }, 'btn-primary small'),
      button('Admin çıkışı', () => {
        S.socket.emit('admin-logout', localStorage.getItem(adminTokenKey()));
        localStorage.removeItem(adminTokenKey());
        setAdmin(false);
        toast('Admin çıkışı yapıldı.');
      }, 'btn-ghost'),
    );
    return;
  }
  box.appendChild(button('👑 Admin girişi', adminLogin, 'btn-ghost'));
}

function adminLogin() {
  S.socket.emit('admin-status', async ({ configured, canSetup } = {}) => {
    if (!configured && !canSetup) {
      return openDialog('👑 Admin girişi', [el('p', null, 'Bu sunucuda admin şifresi henüz belirlenmemiş. Şifre, sunucunun ayarlarından (Render → Environment → ADMIN_PASSWORD) belirlenir.')], [
        { label: 'Tamam', primary: true, onClick: () => closeDialog() },
      ]);
    }
    const pw = el('input');
    pw.type = 'password';
    pw.placeholder = configured ? 'Admin şifresi' : 'Yeni admin şifresi (en az 4 karakter)';
    pw.autocomplete = 'off';
    const info = el('p', 'hint', configured
      ? 'Admin şifresini yaz. Bu cihaz hatırlanır, bir dahakine sorulmaz.'
      : 'Henüz admin yok. Buraya yazdığın şifre admin şifresi olur; bu şifreyi bilen herkes admin olabilir. Kimseyle paylaşma.');
    const submit = () => {
      S.socket.emit('admin-login', { password: pw.value, setup: !configured }, (r) => {
        if (r?.error) return toast(r.error);
        localStorage.setItem(adminTokenKey(), r.token);
        closeDialog();
        setAdmin(true);
        toast('👑 Artık adminsin!');
      });
    };
    pw.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
    openDialog(configured ? '👑 Admin girişi' : '👑 Admin şifresi belirle', [info, pw], [
      { label: 'Vazgeç', onClick: () => closeDialog() },
      { label: configured ? 'Giriş yap' : 'Şifreyi belirle', primary: true, onClick: submit },
    ]);
    setTimeout(() => pw.focus(), 50);
  });
}

/* ---------------- Admin paneli (sekmeli) ---------------- */
// Admin olunca üst bardaki 👑 düğmesiyle açılır
const AP = { tab: 'active', data: null, info: null, day: null };
const AP_TABS = [
  ['active', '👥 Şu an aktif'],
  ['usage', '📊 Günlük kullanım'],
  ['sessions', '📜 Girişler'],
  ['ips', '🌐 IP\'ler'],
  ['devices', '💻 Cihazlar'],
  ['money', '💰 Oyuncular'],
  ['gate', '🚪 Giriş kontrolü'],
  ['manage', '⚙️ Yönetim'],
];
const lowerTR = (n) => String(n).toLocaleLowerCase('tr');
const fmtClock = (t) => new Date(t).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const fmtSec = (s) => {
  const m = Math.round((s || 0) / 60);
  return m < 60 ? `${m} dk` : `${Math.floor(m / 60)} sa ${m % 60} dk`;
};
// Basit tablo: başlıklar + satırlar (her hücre metin ya da öğe)
function apTable(heads, rows, cls = '') {
  const t = el('div', 'ap-table ' + cls);
  t.style.setProperty('--cols', heads.length);
  const h = el('div', 'ap-row head');
  heads.forEach((x) => h.appendChild(el('span', null, x)));
  t.appendChild(h);
  for (const r of rows) {
    const row = el('div', 'ap-row');
    for (const cell of r) row.appendChild(cell instanceof Node ? cell : el('span', null, cell ?? '—'));
    t.appendChild(row);
  }
  if (!rows.length) t.appendChild(el('p', 'hint', 'Henüz kayıt yok.'));
  return t;
}

async function openAdminPanel(tab) {
  if (tab) AP.tab = tab;
  $('#admin-panel').classList.remove('hidden');
  await refreshAdminPanel();
}
function closeAdminPanel() {
  $('#admin-panel').classList.add('hidden');
}
async function refreshAdminPanel() {
  const [stats, info] = await Promise.all([adminEmit({ action: 'stats' }), adminEmit({ action: 'info' })]);
  if (stats.error) return toast(stats.error);
  AP.data = stats;
  AP.info = info;
  AP.day ||= stats.today;
  // Sunucu saati farkı (süreler doğru görünsün)
  AP.offset = stats.now - Date.now();
  renderAdminPanel();
}
function renderAdminPanel() {
  const tabs = $('#ap-tabs');
  tabs.replaceChildren();
  for (const [id, label] of AP_TABS) {
    tabs.appendChild(button(label, () => { AP.tab = id; renderAdminPanel(); }, 'cz-tab' + (AP.tab === id ? ' on' : '')));
  }
  slideTabs(tabs);
  const body = $('#ap-body');
  body.replaceChildren();
  ({ active: apActive, usage: apUsage, sessions: apSessions, ips: apIps, devices: apDevices, money: apMoney, gate: apGate, manage: apManage }[AP.tab])(body);
}
// İşlem yap, sonucu göster, paneli tazele
async function apDo(data, okMsg) {
  const r = await adminEmit(data);
  if (r.error) return toast(r.error);
  if (okMsg) toast(okMsg);
  await refreshAdminPanel();
}

// 👥 Şu an aktif: kim, hangi IP, ne zamandır bağlı, nerede, ne oynuyor
function apActive(body) {
  const d = AP.data;
  const now = Date.now() + AP.offset;
  body.appendChild(el('div', 'ap-sum', `🟢 Şu an ${d.active.length} kişi bağlı`));
  body.appendChild(apTable(
    ['İsim', 'Cihaz', 'IP', 'Ne zamandır bağlı', 'Nerede', 'Ne oynuyor'],
    d.active.map((u) => [
      (u.admin ? '👑 ' : '') + u.name,
      deviceCell(u.device),
      u.ip,
      fmtDur(now - u.since),
      u.voice ? `🔊 ${chName(u.voice)}${u.muted ? ' (mikrofon kapalı)' : ''}` : 'Sohbette',
      u.game ? `🎮 ${u.game.name} · ${fmtDur(now - u.game.since)}` : '—',
    ]),
  ));
  body.appendChild(el('p', 'hint', '"Ne oynuyor" sadece masaüstü uygulamasının yeni sürümünde ve kişi ayarlardan kapatmadıysa görünür.'));
}

// 📊 Günlük kullanım: seçilen günde kim ne kadar çevrimiçi kaldı, seste kaldı, mesaj yazdı, ne oynadı
function apUsage(body) {
  const d = AP.data;
  const days = d.days.map((x) => x.day);
  if (!days.includes(AP.day)) AP.day = days[0] || d.today;
  const pick = el('div', 'chips');
  for (const k of days) pick.appendChild(button(k === d.today ? 'Bugün' : k.slice(8, 10) + '.' + k.slice(5, 7), () => { AP.day = k; renderAdminPanel(); }, 'chip' + (k === AP.day ? ' on' : '')));
  body.appendChild(pick);
  const people = d.days.find((x) => x.day === AP.day)?.people || [];
  const total = people.reduce((a, p) => a + p.online, 0);
  body.appendChild(el('div', 'ap-sum', `${people.length} kişi · toplam ${fmtSec(total)} çevrimiçi`));
  body.appendChild(apTable(
    ['İsim', 'Çevrimiçi', 'Seste', 'Mesaj', 'Oynadıkları'],
    people.map((p) => [
      p.name,
      fmtSec(p.online),
      fmtSec(p.voice),
      String(p.msgs),
      Object.entries(p.games).sort((a, b) => b[1] - a[1]).map(([g, s]) => `${g} (${fmtSec(s)})`).join(', ') || '—',
    ]),
  ));
  body.appendChild(el('p', 'hint', 'Süreler dakikada bir güncellenir. Son 30 gün saklanır.'));
}

// 📜 Girişler: son 200 giriş (isim, IP, giriş-çıkış saati, süre)
function apSessions(body) {
  const now = Date.now() + AP.offset;
  body.appendChild(apTable(
    ['İsim', 'Cihaz', 'IP', 'Giriş', 'Çıkış', 'Süre'],
    AP.data.sessions.map((s) => [s.name, deviceCell(s.device), s.ip, fmtClock(s.start), s.end ? fmtClock(s.end) : '🟢 hâlâ bağlı', fmtDur((s.end || now) - s.start)]),
  ));
}

// 🌐 IP'ler: aynı IP'den hangi isimlerle girildi
function apIps(body) {
  body.appendChild(apTable(
    ['IP', 'Bu IP\'den kullanılan isimler', 'Giriş sayısı', 'Son giriş'],
    AP.data.ips.map((x) => {
      const names = el('span', x.names.length > 1 ? 'ap-multi' : null, x.names.join(', '));
      if (x.names.length > 1) names.title = 'Aynı IP\'den birden çok isimle girilmiş (aynı ev/kişi olabilir)';
      return [x.ip, names, String(x.count), fmtClock(x.last)];
    }),
  ));
  body.appendChild(el('p', 'hint', 'Aynı evdeki herkes aynı IP\'yi kullanabilir; birden çok isim her zaman aynı kişi demek değildir.'));
}

// Cihaz kodu hücresi: tıklayınca Cihazlar sekmesinde o cihaz gösterilir
function deviceCell(dev) {
  if (!dev || dev === '?') return el('span', 'hint', 'eski sürüm');
  const b = button(dev, () => { AP.tab = 'devices'; AP.devFocus = dev; renderAdminPanel(); }, 'ap-dev', 'Bu cihazdan girilen tüm isimleri gör');
  return b;
}

// 💻 Cihazlar: aynı bilgisayardan hangi isimlerle ve hangi IP'lerden girildi (IP değişse de cihaz kodu aynı kalır)
function apDevices(body) {
  const list = AP.data.devices || [];
  const focus = AP.devFocus;
  AP.devFocus = null;
  const multi = list.filter((x) => x.names.length > 1).length;
  body.appendChild(el('div', 'ap-sum', `💻 ${list.length} cihaz · ${multi} cihazdan birden çok isimle girilmiş`));
  const t = apTable(
    ['Cihaz', 'Bu cihazdan kullanılan isimler', 'IP\'ler', 'Giriş sayısı', 'Son giriş'],
    list.map((x) => {
      const names = el('span', x.names.length > 1 ? 'ap-multi' : null, x.names.join(', '));
      if (x.names.length > 1) names.title = 'Aynı bilgisayardan birden çok isimle girilmiş';
      return [el('b', null, x.device), names, x.ips.join(', '), String(x.count), fmtClock(x.last)];
    }),
  );
  body.appendChild(t);
  // Başka sekmeden tıklanan cihaz: satırını parlat ve göster
  if (focus) {
    const row = [...t.querySelectorAll('.ap-row')].find((r) => r.firstChild?.textContent === focus);
    if (row) { row.classList.add('ap-focus'); requestAnimationFrame(() => row.scrollIntoView({ block: 'center' })); }
  }
  // 🔒 İsim kilitleri: her isim ilk girdiği bilgisayara bağlı
  const owners = AP.data.owners || [];
  body.appendChild(el('div', 'ap-sum', `🔒 ${owners.length} isim kilitli · başka bilgisayar bu isimlerle giremez`));
  body.appendChild(apTable(
    ['İsim', 'Sahibi olan cihaz', 'Kilitlendiği zaman', ''],
    owners.map((o) => [
      el('b', null, o.name), deviceCell(o.device), fmtClock(o.since),
      button('🔓 Kilidi aç', async () => {
        if (await confirmBox(`"${o.name}" isminin kilidi açılsın mı? Bu isimle ilk giren bilgisayar yeni sahibi olur (parası da ona geçer).`)) {
          apDo({ action: 'release', name: o.name }, `${o.name} kilidi açıldı`);
        }
      }, 'chip', 'Kişi bilgisayar değiştirdiyse kilidi aç'),
    ]),
  ));
  body.appendChild(el('p', 'hint', 'Cihaz kodu, uygulamanın o bilgisayar için ilk açılışta ürettiği rastgele koddur. IP veya isim değişse de aynı kalır; sadece uygulamanın verileri silinirse ya da başka bilgisayardan girilirse değişir. "eski sürüm" yazanlar henüz yeni arayüzü yüklememiş (uygulamayı yeniden açınca gelir).'));
}

// 💰 Oyuncular: para ver/al/ayarla, at, yasakla
function apMoney(body) {
  const r = AP.info;
  if (!r || r.error) return body.appendChild(el('p', 'hint', 'Liste alınamadı.'));
  const online = new Set(r.online.map(lowerTR));
  const players = [...r.players];
  for (const n of r.online) if (!players.some((p) => lowerTR(p.name) === lowerTR(n))) players.push({ name: n, balance: null });
  const list = el('div', 'adm-list');
  for (const p of players) {
    const row = el('div', 'adm-row');
    const isOn = online.has(lowerTR(p.name));
    row.appendChild(el('span', 'adm-name', (isOn ? '🟢 ' : '⚪ ') + p.name));
    row.appendChild(el('span', 'adm-bal', p.balance == null ? '—' : p.balance.toLocaleString('tr') + ' ₺'));
    const amt = el('input');
    amt.type = 'number';
    amt.placeholder = 'Miktar';
    amt.className = 'adm-amt';
    const n = () => Math.floor(Number(amt.value));
    row.append(
      amt,
      button('➕', () => apDo({ action: 'money', name: p.name, amount: n() }, `${p.name}: +${n()} ₺`), 'chip', 'Bu kadar para ver'),
      button('➖', () => apDo({ action: 'money', name: p.name, amount: -n() }, `${p.name}: −${n()} ₺`), 'chip', 'Bu kadar para al'),
      button('=', () => apDo({ action: 'set', name: p.name, value: n() }, `${p.name}: ${n()} ₺ yapıldı`), 'chip', 'Parasını tam bu miktar yap'),
    );
    if (lowerTR(p.name) !== lowerTR(S.myName)) {
      if (isOn) row.appendChild(button('👢 At', () => apDo({ action: 'kick', name: p.name }, `${p.name} atıldı`), 'chip', 'Sunucudan at (tekrar girebilir)'));
      row.appendChild(button('⛔ Yasakla', async () => {
        if (await confirmBox(`${p.name} yasaklansın mı? Bu isimle bir daha giremez (sen kaldırana kadar).`)) apDo({ action: 'ban', name: p.name }, `${p.name} yasaklandı`);
      }, 'chip danger', 'Bu isimle bir daha giremesin'));
    }
    list.appendChild(row);
  }
  body.append(el('div', 'adm-title', 'Miktar yaz, sonra ➕ ver / ➖ al / = ayarla'), list);
}

// 🚪 Giriş kontrolü: giriş şifresi, admin onayı, bekleyenler, onaylı ve engellenen bilgisayarlar
function apGate(body) {
  const g = AP.info?.gate || { pass: '', approval: false, pending: [], approved: [], rejected: [] };

  // 🔑 Giriş şifresi
  const pass = inputEl('Giriş şifresi (boş = şifresiz)', g.pass, 40);
  const passRow = el('div', 'adm-line');
  passRow.append(
    pass,
    button('💾 Kaydet', () => apDo({ action: 'gate-set', pass: pass.value }, pass.value.trim() ? 'Giriş şifresi kaydedildi' : 'Giriş şifresi kaldırıldı'), 'btn-primary small'),
  );
  if (g.pass) passRow.appendChild(button('✖ Kaldır', () => apDo({ action: 'gate-set', pass: '' }, 'Giriş şifresi kaldırıldı'), 'chip'));

  // ✅ Admin onayı aç/kapat
  const apprRow = el('div', 'adm-line');
  apprRow.append(
    el('span', null, g.approval ? '🟢 Açık: yeni bilgisayarlar senin onayını bekler.' : '⚪ Kapalı: yeni bilgisayarlar onaysız girer.'),
    button(g.approval ? 'Kapat' : 'Aç', () => apDo({ action: 'gate-set', approval: !g.approval }, g.approval ? 'Admin onayı kapatıldı' : 'Admin onayı açıldı'), g.approval ? 'chip' : 'btn-primary small'),
  );

  const act = (action, device, msg) => () => apDo({ action, device }, msg);
  const pending = apTable(['İsim', 'Cihaz', 'IP', 'Ne zaman', ''], g.pending.map((p) => {
    const btns = el('div', 'chips');
    btns.append(
      button('✅ Onayla', act('approve', p.device, `${p.name} onaylandı, birkaç saniye içinde girecek`), 'chip'),
      button('⛔ Engelle', async () => {
        if (await confirmBox(`${p.name} (${p.device}) engellensin mi? Bu bilgisayar başka isimle de giremez.`)) act('reject', p.device, `${p.name} engellendi`)();
      }, 'chip danger'),
    );
    return [p.name, p.device, p.ip || '—', fmtClock(p.ts), btns];
  }));

  const approved = apTable(['İsim', 'Cihaz', 'Onaylandı', ''], g.approved.map((p) => {
    const btns = el('div', 'chips');
    btns.append(
      button('↩ Onayı kaldır', async () => {
        if (await confirmBox(`${p.name} bilgisayarının onayı kaldırılsın mı? Tekrar girmek için yeniden şifre/onay gerekir.`)) act('unapprove', p.device, `${p.name} onayı kaldırıldı`)();
      }, 'chip'),
      button('⛔ Engelle', async () => {
        if (await confirmBox(`${p.name} (${p.device}) engellensin mi? Şu an içerdeyse çıkarılır, başka isimle de giremez.`)) act('reject', p.device, `${p.name} engellendi`)();
      }, 'chip danger'),
    );
    return [p.name, p.device, fmtClock(p.since), btns];
  }));

  const rejected = el('div', 'chips');
  if (!g.rejected.length) rejected.appendChild(el('span', 'hint', 'Engellenen bilgisayar yok.'));
  for (const r of g.rejected) rejected.appendChild(button(`${r.name ? r.name + ' · ' : ''}${r.device} ✖`, act('unreject', r.device, 'Engel kaldırıldı'), 'chip', 'Engeli kaldır'));

  body.append(
    el('div', 'adm-title', '🔑 Giriş şifresi'), passRow,
    el('p', 'hint', 'Şifre koyarsan, daha önce hiç girmemiş bir bilgisayar girerken bu şifreyi yazmak zorunda. Şu anki arkadaşların zaten girdiği için onlara sorulmaz. Şifreyi değiştirmek de içerdekileri etkilemez.'),
    el('div', 'adm-title', '✅ Admin onayı'), apprRow,
    el('p', 'hint', 'Açıkken, ilk kez giren bilgisayar "onay bekleniyor" ekranında kalır; sen onaylayınca kendiliğinden girer. Daha önce girmiş bilgisayarlar etkilenmez.'),
    el('div', 'adm-title', `⏳ Onay bekleyenler (${g.pending.length})`), pending,
    el('div', 'adm-title', '⛔ Engellenen bilgisayarlar (tıkla: engeli kaldır)'), rejected,
    el('div', 'adm-title', `💻 Girebilen bilgisayarlar (${g.approved.length})`), approved,
  );
}

// ⚙️ Yönetim: duyuru, yasaklılar, kanal temizleme, para sıfırlama
function apManage(body) {
  const r = AP.info || { banned: [] };
  const ann = inputEl('Herkese duyuru yaz…', '', 200);
  const annRow = el('div', 'adm-line');
  annRow.append(ann, button('📢 Gönder', async () => {
    const res = await adminEmit({ action: 'announce', text: ann.value });
    if (res.error) return toast(res.error);
    ann.value = '';
    toast('Duyuru gönderildi');
  }, 'btn-primary small'));

  // 😇 Küfür yazılınca mesajın yerine geçecek cümle
  const rep = inputEl('Küfür yazan kişinin mesajı yerine ne yazsın?', r.repent || '', 200);
  const repRow = el('div', 'adm-line');
  repRow.append(
    rep,
    button('💾 Kaydet', () => apDo({ action: 'repent', text: rep.value }, 'Küfür cümlesi kaydedildi'), 'btn-primary small'),
    button('↺', () => apDo({ action: 'repent', text: '' }, 'Varsayılan cümleye dönüldü'), 'chip', `Varsayılana dön: "${r.repentDefault || ''}"`),
  );

  // 🚫 Panelden eklenen yasaklı kelimeler
  const wordIn = inputEl('Yasaklanacak kelime yaz (örn. salak)…', '', 40);
  const addWord = () => {
    if (!wordIn.value.trim()) return;
    apDo({ action: 'word-add', word: wordIn.value }, `"${wordIn.value.trim()}" yasaklı kelimelere eklendi`);
  };
  wordIn.onkeydown = (e) => { if (e.key === 'Enter') addWord(); };
  const wordRow = el('div', 'adm-line');
  wordRow.append(wordIn, button('➕ Ekle', addWord, 'btn-primary small'));
  const words = el('div', 'chips');
  if (!(r.words || []).length) words.appendChild(el('span', 'hint', 'Henüz eklediğin kelime yok (hazır küfür listesi zaten çalışıyor).'));
  for (const w of r.words || []) words.appendChild(button(`${w} ✖`, () => apDo({ action: 'word-remove', word: w }, `"${w}" listeden çıkarıldı`), 'chip', 'Listeden çıkar'));

  const bans = el('div', 'chips');
  if (!r.banned.length) bans.appendChild(el('span', 'hint', 'Yasaklı kimse yok.'));
  for (const b of r.banned) bans.appendChild(button(`${b} ✖`, () => apDo({ action: 'unban', name: b }, `${b} yasağı kaldırıldı`), 'chip', 'Yasağı kaldır'));

  const ch = S.view.type === 'channel' ? chatChannel(S.view.id) : null;
  const danger = el('div', 'chips');
  if (ch) danger.appendChild(button(`🧹 #${ch.name} kanalını temizle`, async () => {
    if (await confirmBox(`#${ch.name} kanalındaki tüm mesajlar herkesten silinsin mi?`)) apDo({ action: 'clear', channel: ch.id }, 'Kanal temizlendi');
  }, 'chip danger'));
  danger.appendChild(button('💸 Herkesin parasını sıfırla', async () => {
    if (await confirmBox('Herkesin parası başlangıç miktarına dönsün mü? Sıralama da sıfırlanır.')) apDo({ action: 'reset-all' }, 'Herkesin parası sıfırlandı');
  }, 'chip danger'));
  danger.appendChild(button('🗑️ Kayıtları kalıcı sil…', wipeDialog, 'chip danger', 'Mesajları, giriş kayıtlarını, isim kilitlerini, para tablosunu sil'));

  body.append(
    el('div', 'adm-title', '📢 Duyuru'), annRow,
    el('div', 'adm-title', '😇 Küfür yazılınca mesajın yerine yazılacak cümle'), repRow,
    el('p', 'hint', 'Biri sohbette ya da özel mesajda küfür ederse mesajının tamamı bu cümleye dönüşür. Boş bırakıp kaydedersen varsayılana döner.'),
    el('div', 'adm-title', '🚫 Yasaklı kelimelerim (tıkla: çıkar)'), wordRow, words,
    el('p', 'hint', '4 ve daha uzun kelimeler her yazımda yakalanır ("salak" → "salaksın", "s a l a k"). 1-3 harfliler sadece tek başına yazılınca yakalanır ("mal" yasaklanınca "kemal" bozulmaz); ekli hallerini ayrıca ekleyebilirsin.'),
    el('div', 'adm-title', '⛔ Yasaklılar (tıkla: yasağı kaldır)'), bans,
    el('div', 'adm-title', '⚠️ Dikkat'), danger,
    el('p', 'hint', 'Mesaj silmek için sohbette mesajın üstüne gel ve 🗑 düğmesine bas.'),
  );
}

$('#admin-btn').onclick = () => openAdminPanel();
$('#ap-close').onclick = closeAdminPanel;
$('#ap-refresh').onclick = () => refreshAdminPanel();
$('#admin-panel').addEventListener('mousedown', (e) => { if (e.target.id === 'admin-panel') closeAdminPanel(); });

// Kalıcı silme: ne silineceğini seç, sonra bir kez daha onayla
function wipeDialog() {
  const parts = [
    ['messages', '💬 Tüm kanal mesajları ve gönderilen resimler'],
    ['logins', '📋 Giriş kayıtları (kim ne zaman girdi, IP\'ler, cihazlar, günlük süreler)'],
    ['owners', '🔒 İsim kilitleri (isimler tekrar ilk girene ait olur)'],
    ['money', '💰 Para tablosu (herkes 1000 ₺ ile yeniden başlar)'],
  ];
  const boxes = {};
  const list = parts.map(([k, text]) => {
    const row = el('div', 'wipe-opt');
    row.style.cssText = 'display:flex;gap:10px;align-items:center;margin:8px 0;cursor:pointer;text-align:left';
    boxes[k] = Object.assign(document.createElement('input'), { type: 'checkbox', checked: true });
    boxes[k].style.cssText = 'margin:0;flex:none;width:18px;height:18px';
    const t = el('span', null, text);
    t.onclick = () => { boxes[k].checked = !boxes[k].checked; };
    row.append(boxes[k], t);
    return row;
  });
  openDialog('🗑️ Kayıtları kalıcı sil', [
    el('p', 'hint', 'Seçtiklerin sunucudan tamamen silinir, geri getirilemez. Özel mesajlar sunucuda tutulmadığı için bunlar herkesin kendi bilgisayarında kalır.'),
    ...list,
  ], [
    { label: 'Vazgeç', onClick: () => closeDialog() },
    { label: 'Sil', primary: true, onClick: async () => {
      const sel = Object.fromEntries(Object.entries(boxes).map(([k, b]) => [k, b.checked]));
      closeDialog();
      if (!Object.values(sel).some(Boolean)) return toast('Hiçbir şey seçilmedi.');
      const names = parts.filter(([k]) => sel[k]).map(([, t]) => t.split(' (')[0]).join(', ');
      if (await confirmBox(`Şunlar kalıcı olarak silinecek: ${names}. Geri dönüşü yok. Emin misin?`)) apDo({ action: 'wipe', parts: sel }, 'Seçilen kayıtlar silindi');
    } },
  ]);
}

// Basit evet/hayır sorusu (admin paneli açıkken üstüne açılır, sonra panel tazelenir)
function confirmBox(text) {
  return new Promise((resolve) => {
    openDialog('Emin misin?', [el('p', null, text)], [
      { label: 'Vazgeç', onClick: () => { closeDialog(); resolve(false); } },
      { label: 'Evet', primary: true, onClick: () => { closeDialog(); resolve(true); } },
    ]);
  });
}
