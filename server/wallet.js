// Oyun parası (gerçek para değil): herkes 1000 ₺ ile başlar.
// Bakiyeler isme göre tutulur; store.js ile diske ya da Upstash veritabanına kaydedilir.
const createStore = require('./store');
const onShutdown = require('./shutdown');

const START = 1000; // başlangıç parası
const DAILY = 200; // günlük bonus
const DAY = 24 * 60 * 60 * 1000;

module.exports = function createWallet({ file, onChange }) {
  const store = createStore(file);
  let data = {};
  // Kayıtlı bakiyeleri yükle (sunucu bu bitince bağlantı kabul etmeye başlar)
  const ready = store.load().then((d) => {
    if (d && typeof d === 'object') data = { ...d, ...data };
  });

  // Kaydetme: art arda değişiklikleri toplayıp bir saniyede bir yaz
  let saveTimer = null;
  let saving = null;
  let dirty = false;
  async function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (saving) {
      dirty = true;
      return saving;
    }
    saving = store.save(data);
    await saving;
    saving = null;
    if (dirty) {
      dirty = false;
      return saveNow();
    }
  }
  const save = () => { saveTimer ||= setTimeout(saveNow, 1000); };

  const key = (name) => String(name).trim().toLocaleLowerCase('tr');
  function get(name) {
    const k = key(name);
    if (!data[k]) {
      data[k] = { name, balance: START, won: 0, lost: 0, played: 0, best: 0, daily: 0 };
      save();
    }
    data[k].name = name; // görünen ad (büyük/küçük harf) son girişteki gibi olsun
    return data[k];
  }
  const pub = (r) => ({ name: r.name, balance: r.balance, won: r.won, lost: r.lost, played: r.played, best: r.best, daily: r.daily });

  // Bahsi al (yetmiyorsa hata mesajı döner)
  function take(name, bet) {
    const r = get(name);
    if (!Number.isInteger(bet) || bet < 10) return 'En az 10 ₺ yatırabilirsin.';
    if (bet > 1_000_000) return 'En fazla 1.000.000 ₺ yatırabilirsin.';
    if (r.balance < bet) return `Yeterli paran yok (${r.balance} ₺).`;
    r.balance -= bet;
    save();
    onChange(r);
    return null;
  }
  // Oyun bitti: kazancı ver ve istatistiği yaz (net = kazanç - bahis)
  function settle(name, bet, payout) {
    const r = get(name);
    r.balance += payout;
    r.played++;
    const net = payout - bet;
    if (net > 0) r.won += net;
    if (net < 0) r.lost += -net;
    if (net > r.best) r.best = net;
    save();
    onChange(r);
    return r;
  }
  // Bahissiz ödül (mini oyun kazananlara) veya iade
  function give(name, amount) {
    const r = get(name);
    r.balance += amount;
    save();
    onChange(r);
    return r;
  }
  function daily(name) {
    const r = get(name);
    const wait = r.daily + DAY - Date.now();
    if (wait > 0) return { error: `Günlük bonus için ${Math.ceil(wait / 3600000)} saat daha bekle.` };
    r.daily = Date.now();
    r.balance += DAILY;
    save();
    onChange(r);
    return { ok: true, amount: DAILY };
  }
  function top(n = 20) {
    return Object.values(data)
      .sort((a, b) => b.balance - a.balance)
      .slice(0, n)
      .map(pub);
  }

  // Sunucu kapanırken (ör. Render yeni sürüme geçerken) bekleyen kaydı yaz
  onShutdown(async () => {
    if (saveTimer || saving) await saveNow();
  });
  // Admin: bakiyeyi doğrudan ayarla / herkesi sıfırla
  function set(name, value) {
    const r = get(name);
    r.balance = Math.max(0, Math.floor(value));
    save();
    onChange(r);
    return pub(r);
  }
  function resetAll() {
    for (const r of Object.values(data)) Object.assign(r, { balance: START, won: 0, lost: 0, played: 0, best: 0, daily: 0 });
    save();
    for (const r of Object.values(data)) onChange(r);
  }
  const all = () => top(Infinity);

  // Filtre eklenmeden önce açılmış küfürlü isimli kayıtları sil (para tablosunda görünmesinler)
  function purge(isBadName) {
    const gone = Object.keys(data).filter((k) => isBadName(data[k].name));
    for (const k of gone) delete data[k];
    if (gone.length) save();
    return gone;
  }
  // Admin: herkesin kaydını tamamen sil (herkes yeniden başlangıç parasıyla başlar)
  async function wipe() {
    for (const k of Object.keys(data)) delete data[k];
    await saveNow();
  }
  return { ready, remote: store.remote, get: (n) => pub(get(n)), take, settle, give, daily, top, all, set, resetAll, purge, wipe, START, DAILY };
};
