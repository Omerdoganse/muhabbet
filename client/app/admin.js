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
  socket.on('kicked', (reason) => {
    socket.io.opts.reconnection = false;
    leaveVoice();
    releaseMic();
    socket.close();
    S.socket = null;
    $('#settings').classList.add('hidden');
    $('#casino')?.classList.add('hidden');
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

/* ---------------- Admin paneli ---------------- */
async function openAdminPanel() {
  const r = await adminEmit({ action: 'info' });
  if (r.error) return toast(r.error);
  const online = new Set(r.online.map((n) => n.toLocaleLowerCase('tr')));
  // Çevrimiçi olup henüz oynamamış kişiler de listede olsun
  const players = [...r.players];
  for (const n of r.online) if (!players.some((p) => p.name.toLocaleLowerCase('tr') === n.toLocaleLowerCase('tr'))) players.push({ name: n, balance: null });

  const done = async (res, msg) => {
    if (res.error) return toast(res.error);
    if (msg) toast(msg);
    openAdminPanel(); // listeyi tazele
  };

  // Oyuncular
  const list = el('div', 'adm-list');
  for (const p of players) {
    const row = el('div', 'adm-row');
    const isOn = online.has(p.name.toLocaleLowerCase('tr'));
    row.appendChild(el('span', 'adm-name', (isOn ? '🟢 ' : '⚪ ') + p.name));
    row.appendChild(el('span', 'adm-bal', p.balance == null ? '—' : p.balance.toLocaleString('tr') + ' ₺'));
    const amt = el('input');
    amt.type = 'number';
    amt.placeholder = 'Miktar';
    amt.className = 'adm-amt';
    const n = () => Math.floor(Number(amt.value));
    row.append(
      amt,
      button('➕', async () => done(await adminEmit({ action: 'money', name: p.name, amount: n() }), `${p.name}: +${n()} ₺`), 'chip', 'Bu kadar para ver'),
      button('➖', async () => done(await adminEmit({ action: 'money', name: p.name, amount: -n() }), `${p.name}: −${n()} ₺`), 'chip', 'Bu kadar para al'),
      button('=', async () => done(await adminEmit({ action: 'set', name: p.name, value: n() }), `${p.name}: ${n()} ₺ yapıldı`), 'chip', 'Parasını tam bu miktar yap'),
    );
    if (p.name.toLocaleLowerCase('tr') !== S.myName.toLocaleLowerCase('tr')) {
      if (isOn) row.appendChild(button('👢 At', async () => done(await adminEmit({ action: 'kick', name: p.name }), `${p.name} atıldı`), 'chip', 'Sunucudan at (tekrar girebilir)'));
      row.appendChild(button('⛔ Yasakla', async () => {
        if (!(await confirmBox(`${p.name} yasaklansın mı? Bu isimle bir daha giremez (sen kaldırana kadar).`))) return openAdminPanel();
        done(await adminEmit({ action: 'ban', name: p.name }), `${p.name} yasaklandı`);
      }, 'chip danger', 'Bu isimle bir daha giremesin'));
    }
    list.appendChild(row);
  }

  // Yasaklılar
  const bans = el('div', 'chips');
  if (!r.banned.length) bans.appendChild(el('span', 'hint', 'Yasaklı kimse yok.'));
  for (const b of r.banned) bans.appendChild(button(`${b} ✖`, async () => done(await adminEmit({ action: 'unban', name: b }), `${b} yasağı kaldırıldı`), 'chip', 'Yasağı kaldır'));

  // Duyuru
  const ann = inputEl('Herkese duyuru yaz…', '', 200);
  const annRow = el('div', 'adm-line');
  annRow.append(ann, button('📢 Gönder', async () => {
    const res = await adminEmit({ action: 'announce', text: ann.value });
    if (res.error) return toast(res.error);
    ann.value = '';
  }, 'btn-primary small'));

  // Kanal ve para işlemleri
  const ch = S.view.type === 'channel' ? chatChannel(S.view.id) : null;
  const danger = el('div', 'chips');
  if (ch) danger.appendChild(button(`🧹 #${ch.name} kanalını temizle`, async () => {
    if (!(await confirmBox(`#${ch.name} kanalındaki tüm mesajlar herkesten silinsin mi?`))) return openAdminPanel();
    done(await adminEmit({ action: 'clear', channel: ch.id }), 'Kanal temizlendi');
  }, 'chip danger'));
  danger.appendChild(button('💸 Herkesin parasını sıfırla', async () => {
    if (!(await confirmBox('Herkesin parası başlangıç miktarına dönsün mü? Sıralama da sıfırlanır.'))) return openAdminPanel();
    done(await adminEmit({ action: 'reset-all' }), 'Herkesin parası sıfırlandı');
  }, 'chip danger'));

  openDialog('👑 Admin paneli', [
    el('div', 'adm-title', '💰 Oyuncular (miktar yaz, sonra ➕ ver / ➖ al / = ayarla)'),
    list,
    el('div', 'adm-title', '📢 Duyuru'),
    annRow,
    el('div', 'adm-title', '⛔ Yasaklılar (tıkla: yasağı kaldır)'),
    bans,
    el('div', 'adm-title', '⚠️ Dikkat'),
    danger,
    el('p', 'hint', 'Mesaj silmek için sohbette mesajın üstüne gel ve 🗑 düğmesine bas.'),
  ], [{ label: 'Kapat', onClick: () => closeDialog() }]);
  $('#dialog .modal-card').classList.add('wide');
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
