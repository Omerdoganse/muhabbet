'use strict';
// Kumarhane: oyun parasıyla (gerçek para değil) Blackjack, Rulet, Slot, Zar, Yazı-Tura, Düello ve sıralama.
// Sonuçları sunucu belirler; burası sadece gösterir ve canlandırır.
// renderer.js'deki yardımcıları kullanır: $, el, button, toast, S, gameAct, openDialog...

const CZ = {
  balance: null, // sunucudaki gerçek bakiye
  shown: null, // ekranda görünen (canlandırma bitene kadar eski değer kalır)
  busy: false, // bir oyun canlanırken
  top: [],
  me: null,
  tab: 'bj',
  bet: Number(localStorage.getItem('czBet')) || 50,
  bj: null, // açık blackjack eli
  rlPick: { pick: 'red', n: null },
  START: 1000,
  DAILY: 200,
};
const fmt = (n) => (n == null ? '—' : Number(n).toLocaleString('tr'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const czEmit = (ev, data) => new Promise((res) => {
  const t = setTimeout(() => res({ error: 'Sunucu cevap vermedi.' }), 5000);
  const cb = (r) => { clearTimeout(t); res(r || {}); };
  if (data === undefined) S.socket.emit(ev, cb);
  else S.socket.emit(ev, data, cb);
});

/* ---------------- Bakiye ---------------- */
function showBalance(n) {
  CZ.shown = n;
  $('#coin-bal').textContent = fmt(n) + ' ₺';
  $('#cz-bal').textContent = fmt(n);
}
function setBalance(n) {
  CZ.balance = n;
  if (!CZ.busy) showBalance(n);
}
async function refreshWallet() {
  const r = await czEmit('wallet-get');
  if (!r.me) return;
  CZ.me = r.me;
  CZ.top = r.top;
  CZ.START = r.START;
  CZ.DAILY = r.DAILY;
  setBalance(r.me.balance);
  if (CZ.tab === 'rank' && !$('#casino').classList.contains('hidden')) renderTab();
}
// renderer.js bağlanınca çağırır
function casinoAttach(socket) {
  socket.on('init', refreshWallet);
  socket.on('wallet', ({ balance }) => setBalance(balance));
  socket.on('leaderboard', (top) => {
    CZ.top = top;
    if (CZ.tab === 'rank' && !$('#casino').classList.contains('hidden')) renderTab();
  });
  socket.on('casino-news', (text) => toast(text, 5000));
  socket.on('bjt', onTable);
  // Yeniden bağlanınca masayı izlemeye devam et
  socket.on('init', () => { CZ.watching = false; setWatch(); });
}
// Oyun canlanırken bakiye değişimi görünmesin; bitince gerçek bakiye gösterilir
async function play(fn) {
  if (CZ.busy) return;
  CZ.busy = true;
  try {
    await fn();
  } finally {
    CZ.busy = false;
    if (CZ.balance != null) showBalance(CZ.balance);
  }
}

/* ---------------- Pencere ---------------- */
const TABS = [
  ['bj', '🃏 Blackjack'],
  ['table', '👥 Ortak Masa'],
  ['roulette', '🎡 Rulet'],
  ['slot', '🎰 Slot'],
  ['dice', '🎲 Zar'],
  ['coin', '🪙 Yazı-Tura'],
  ['duel', '⚔️ Düello'],
  ['rank', '🏆 Sıralama'],
];
function openCasino(tab) {
  if (tab) CZ.tab = tab;
  $('#casino').classList.remove('hidden');
  refreshWallet();
  renderTabs();
  renderTab();
}
function closeCasino() {
  $('#casino').classList.add('hidden');
  setWatch();
}
$('#casino-btn').onclick = () => openCasino();
$('#cz-close').onclick = closeCasino;
$('#casino').addEventListener('mousedown', (e) => { if (e.target.id === 'casino') closeCasino(); });
$('#cz-daily').onclick = async () => {
  const r = await czEmit('wallet-daily');
  if (r.error) return toast(r.error);
  toast(`🎁 +${r.amount} ₺ günlük bonus!`);
};

function renderTabs() {
  const box = $('#cz-tabs');
  box.replaceChildren();
  for (const [id, label] of TABS) {
    box.appendChild(button(label, () => {
      if (CZ.busy) return;
      CZ.tab = id;
      renderTabs();
      renderTab();
    }, 'cz-tab' + (CZ.tab === id ? ' on' : '')));
  }
  slideTabs(box);
}
function renderTab() {
  const body = $('#cz-body');
  body.replaceChildren();
  setWatch();
  ({ bj: bjTab, table: tableTab, roulette: rouletteTab, slot: slotTab, dice: diceTab, coin: coinTab, duel: duelTab, rank: rankTab }[CZ.tab])(body);
}

// Bahis seçici: miktar + hızlı düğmeler
function betEl() {
  const box = el('div', 'cz-bet');
  const input = el('input');
  input.type = 'number';
  input.min = 10;
  input.step = 10;
  input.value = CZ.bet;
  const set = (v) => {
    v = Math.max(10, Math.floor(Number(v) || 10));
    CZ.bet = v;
    input.value = v;
    localStorage.setItem('czBet', v);
  };
  input.onchange = () => set(input.value);
  box.append(el('span', 'cz-label', 'Bahis'), input, el('span', null, '₺'));
  for (const v of [10, 50, 100, 500]) box.appendChild(button(String(v), () => set(v), 'chip'));
  box.appendChild(button('½', () => set(CZ.bet / 2), 'chip', 'Yarıya indir'));
  box.appendChild(button('2×', () => set(CZ.bet * 2), 'chip', 'İkiye katla'));
  box.appendChild(button('Hepsi', () => set(CZ.balance || 10), 'chip', 'Tüm paranı yatır'));
  return box;
}
function resultEl() {
  return el('div', 'cz-result');
}
function showResult(box, net, text) {
  box.className = 'cz-result ' + (net > 0 ? 'win' : net < 0 ? 'lose' : 'push');
  box.textContent = text + (net > 0 ? `  +${fmt(net)} ₺` : net < 0 ? `  −${fmt(-net)} ₺` : '');
  if (net > 0) {
    beep(880, 0.15);
    // Kazanınca altın para yağmuru; büyük kazançta (bahsin 5 katı ve üstü) pencere sallanır
    const card = $('#casino .modal-card');
    const big = net >= (CZ.bet || 1) * 5;
    rain(card, ['🪙', '💰', '🪙', '✨'], big ? 42 : 20, big ? 1900 : 1400);
    if (big && animOn()) {
      card.classList.remove('shake');
      void card.offsetWidth;
      card.classList.add('shake');
      setTimeout(() => card.classList.remove('shake'), 700);
    }
  }
}

/* ---------------- Blackjack ---------------- */
const RED_SUITS = new Set(['♥', '♦']);
function cardEl(c) {
  if (!c) return el('div', 'pcard back', '🂠');
  const e = el('div', 'pcard' + (RED_SUITS.has(c.s) ? ' red' : ''));
  e.append(el('span', 'pc-r', c.r), el('span', 'pc-s', c.s));
  return e;
}
const BJ_TEXT = {
  win: ['🏆 Kazandın!', 1],
  blackjack: ['🃏 BLACKJACK! (3:2)', 1],
  push: ['🤝 Berabere, bahis iade', 0],
  lose: ['😢 Kasa kazandı', -1],
  bust: ['💥 21\'i geçtin!', -1],
};
function bjTab(body) {
  const table = el('div', 'bj-table');
  const h = CZ.bj;
  const row = (label, cards, tot) => {
    const r = el('div', 'bj-row');
    r.appendChild(el('div', 'bj-label', label + (tot != null ? ` — ${tot}` : '')));
    const cs = el('div', 'bj-cards');
    (cards || []).forEach((c) => cs.appendChild(cardEl(c)));
    r.appendChild(cs);
    return r;
  };
  table.appendChild(row('Kasa', h ? h.dealer : [null, null], h ? h.dTotal : null));
  table.appendChild(row('Sen', h ? h.player : [], h ? h.pTotal : null));
  body.appendChild(table);
  const res = resultEl();
  body.appendChild(res);
  if (h && h.done) {
    const [text] = BJ_TEXT[h.result] || ['Bitti'];
    showResult(res, h.payout - h.bet, text);
  }
  const act = el('div', 'cz-actions');
  const send = (action) => play(async () => {
    const r = await czEmit('bj', action === 'deal' ? { action, bet: CZ.bet } : { action });
    if (r.error) return toast(r.error);
    CZ.bj = r.hand;
    renderTab();
    if (r.hand.done) await sleep(400);
  });
  if (!h || h.done) {
    body.appendChild(betEl());
    act.appendChild(button('🃏 Kart dağıt', () => send('deal'), 'btn-primary'));
  } else {
    act.appendChild(button('➕ Kart çek', () => send('hit'), 'btn-primary'));
    act.appendChild(button('✋ Dur', () => send('stand'), 'btn-primary'));
    if (h.canDouble) act.appendChild(button(`2× İkiye katla (${fmt(h.bet)} ₺ daha)`, () => send('double'), 'btn-ghost'));
    act.appendChild(el('span', 'hint', `Masadaki bahis: ${fmt(h.bet)} ₺`));
  }
  body.appendChild(act);
  body.appendChild(el('p', 'hint', '21\'e en yakın olan kazanır, 21\'i geçen yanar. Kasa 17\'ye kadar kart çeker. Blackjack (ilk iki kartta 21) 2,5 katı öder.'));
}

/* ---------------- 👥 Ortak Blackjack masası ---------------- */
// Herkes aynı masada, aynı kasaya karşı; masaya bakan herkes kartları ve sırayı canlı görür
CZ.table = null;
CZ.watching = false;
CZ.tSeen = {}; // daha önce gösterilen kart sayıları (sadece yeni kartlar dağıtılarak gelsin)
CZ.tMode = '';
const tableOpen = () => !$('#casino').classList.contains('hidden') && CZ.tab === 'table';
function setWatch() {
  const want = tableOpen();
  if (want === CZ.watching || !S.socket) return;
  CZ.watching = want;
  S.socket.emit('bjt-watch', want, (st) => { if (want && st) onTable(st); });
}
const mySeat = () => CZ.table?.seats.find((s) => s.name === S.myName);
const serverNow = () => Date.now() + (S.serverOffset || 0);
function onTable(st) {
  const prev = CZ.table;
  CZ.table = st;
  const me = st.seats.find((s) => s.name === S.myName);
  // Sıra bana geldi: kısa ses
  if (st.turn === S.myName && prev?.turn !== S.myName) beep(760, 0.12);
  if (tableOpen()) drawTable();
  // El bitti: benim sonucum (para yağmuru vs.)
  if (st.phase === 'result' && prev?.phase !== 'result' && me?.result && tableOpen()) {
    const [text] = BJ_TEXT[me.result] || ['Bitti'];
    showResult($('#bjt-res'), me.payout - me.bet, text);
  }
}
function tableTab(body) {
  body.append(el('div', 'bjt-area'), Object.assign(el('div', 'cz-result'), { id: 'bjt-res' }), el('div', 'bjt-controls'));
  body.appendChild(el('p', 'hint', 'Masaya en fazla 5 kişi oturur. İlk bahis konunca 15 sn içinde herkes bahsini koyar, sonra kartlar dağıtılır. Sırası gelen 20 sn içinde oynamazsa otomatik "Dur" sayılır. Kurallar normal Blackjack ile aynı.'));
  CZ.tMode = '';
  CZ.tSeen = {};
  drawTable();
}
function drawTable() {
  const area = $('#cz-body .bjt-area');
  if (!area) return;
  const t = CZ.table;
  if (!t) { area.replaceChildren(el('div', 'hint', 'Masa yükleniyor…')); return; }
  const seen = CZ.tSeen;
  const cardsEl = (key, cards) => {
    const box = el('div', 'bjt-cards');
    const old = seen[key] || 0;
    cards.forEach((c, i) => {
      const e = cardEl(c);
      if (i < old) e.classList.add('still');
      else e.style.animationDelay = (i - old) * 120 + 'ms';
      box.appendChild(e);
    });
    seen[key] = cards.filter(Boolean).length === cards.length ? cards.length : cards.length - 1; // kapalı kart açılınca o da dönsün
    return box;
  };
  if (t.phase === 'waiting') CZ.tSeen = {};
  // Kasa
  const dealer = el('div', 'bjt-dealer');
  dealer.appendChild(el('div', 'bj-label', '🎩 Kasa' + (t.dTotal != null ? ` — ${t.dTotal}` : '')));
  dealer.appendChild(t.dealer.length ? cardsEl('dealer', t.dealer) : el('div', 'bjt-empty', 'Kartlar bahislerden sonra dağıtılır'));
  // Durum satırı (geri sayımlı)
  const status = el('div', 'bjt-status');
  const left = el('b', 'bjt-timer');
  if (t.deadline) left.dataset.until = t.deadline;
  const turnName = t.turn === S.myName ? 'Sıra sende!' : t.turn ? `Sıra: ${t.turn}` : '';
  const phaseText = {
    waiting: t.seats.some((s) => s.bet) ? '💰 Bahisler toplanıyor…' : t.seats.length ? '💰 İlk bahsi bekliyor' : '🪑 Masa boş — ilk oturan sen ol',
    playing: '🃏 ' + turnName,
    dealer: '🎩 Kasa kartlarını açıyor…',
    result: '🏁 El bitti — yeni el birazdan',
  }[t.phase];
  status.append(el('span', null, phaseText), left);
  // Koltuklar
  const seats = el('div', 'bjt-seats');
  for (let i = 0; i < t.max; i++) {
    const s = t.seats[i];
    if (!s) { seats.appendChild(el('div', 'bjt-seat empty', '🪑 Boş koltuk')); continue; }
    const mine = s.name === S.myName;
    const seat = el('div', 'bjt-seat' + (mine ? ' me' : '') + (t.turn === s.name ? ' turn' : '') + (s.away ? ' away' : ''));
    const head = el('div', 'bjt-name', (mine ? '⭐ ' : '') + s.name + (s.away ? ' (kalktı)' : ''));
    seat.appendChild(head);
    if (s.cards.length) seat.appendChild(cardsEl('s:' + s.name, s.cards));
    else seat.appendChild(el('div', 'bjt-empty', s.bet ? '✅ Bahis hazır' : t.phase === 'waiting' ? '⏳ Bahis bekleniyor' : '👀 Sonraki eli bekliyor'));
    const info = el('div', 'bjt-info');
    if (s.bet) info.appendChild(el('span', 'bjt-chip', `💰 ${fmt(s.bet)} ₺`));
    if (s.total != null) info.appendChild(el('span', 'bjt-total', String(s.total)));
    const tag = s.result
      ? { win: '🏆 Kazandı', blackjack: '🃏 Blackjack!', push: '🤝 Berabere', lose: '😢 Kaybetti', bust: '💥 Yandı' }[s.result]
      : { bj: '🃏 Blackjack!', bust: '💥 Yandı', stand: '✋ Durdu' }[s.status];
    if (tag) info.appendChild(el('span', 'bjt-tag ' + (s.result || s.status), tag + (s.result ? ` ${s.payout - s.bet > 0 ? '+' : s.payout - s.bet < 0 ? '−' : ''}${s.payout !== s.bet ? fmt(Math.abs(s.payout - s.bet)) + ' ₺' : ''}` : '')));
    seat.appendChild(info);
    seats.appendChild(seat);
  }
  const felt = el('div', 'bj-table bjt-felt');
  felt.append(dealer, status, seats);
  area.replaceChildren(felt);
  if (t.phase === 'waiting') $('#bjt-res') && ($('#bjt-res').className = 'cz-result', $('#bjt-res').textContent = '');
  tickTimers();
  drawControls();
}
// Kontroller sadece durum değişince yeniden çizilir (bahis kutusuna yazarken odak kaybolmasın)
function drawControls() {
  const box = $('#cz-body .bjt-controls');
  if (!box) return;
  const t = CZ.table;
  const me = mySeat();
  const myTurn = t.phase === 'playing' && t.turn === S.myName;
  const mode = [!!me, t.phase, me?.bet || 0, myTurn, me?.cards.length || 0, t.seats.length >= t.max].join('|');
  if (mode === CZ.tMode) return;
  CZ.tMode = mode;
  box.replaceChildren();
  const send = async (action, extra = {}) => {
    const r = await czEmit('bjt', { action, ...extra });
    if (r.error) toast(r.error);
  };
  const act = el('div', 'cz-actions');
  if (!me) {
    const full = t.seats.length >= t.max;
    const b = button(full ? '🪑 Masa dolu' : '🪑 Masaya otur', () => send('sit'), 'btn-primary');
    b.disabled = full;
    act.appendChild(b);
    act.appendChild(el('span', 'hint', 'Oturmadan da izleyebilirsin.'));
  } else {
    if (t.phase === 'waiting' && !me.bet) {
      box.appendChild(betEl());
      act.appendChild(button('💰 Bahsi koy', () => send('bet', { bet: CZ.bet }), 'btn-primary'));
    } else if (t.phase === 'waiting') {
      act.appendChild(el('span', 'hint', `Bahsin masada (${fmt(me.bet)} ₺). Diğerleri bekleniyor…`));
    }
    if (myTurn) {
      act.appendChild(button('➕ Kart çek', () => send('hit'), 'btn-primary'));
      act.appendChild(button('✋ Dur', () => send('stand'), 'btn-primary'));
      if (me.cards.length === 2) act.appendChild(button(`2× İkiye katla (${fmt(me.bet)} ₺ daha)`, () => send('double'), 'btn-ghost'));
    }
    act.appendChild(button('🚪 Masadan kalk', () => send('leave'), 'btn-ghost'));
  }
  box.appendChild(act);
}
// Geri sayımlar (bahis süresi, sıra süresi)
function tickTimers() {
  document.querySelectorAll('.bjt-timer[data-until]').forEach((e) => {
    const s = Math.max(0, Math.ceil((Number(e.dataset.until) - serverNow()) / 1000));
    e.textContent = `⏱ ${s} sn`;
    e.classList.toggle('low', s <= 5);
  });
}
setInterval(() => { if (tableOpen()) tickTimers(); }, 250);

/* ---------------- Rulet ---------------- */
const RL_RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const rlColor = (n) => (n === 0 ? 'green' : RL_RED.has(n) ? 'red' : 'black');
const RL_PICKS = [
  ['red', '🔴 Kırmızı', 2], ['black', '⚫ Siyah', 2], ['even', 'Çift', 2], ['odd', 'Tek', 2],
  ['low', '1–18', 2], ['high', '19–36', 2], ['dozen1', '1–12', 3], ['dozen2', '13–24', 3], ['dozen3', '25–36', 3],
];
function rouletteTab(body) {
  const wheel = el('div', 'rl-ball green', '?');
  body.appendChild(wheel);
  const res = resultEl();
  body.appendChild(res);
  const picks = el('div', 'rl-picks');
  const draw = () => {
    picks.replaceChildren();
    for (const [id, label, x] of RL_PICKS) {
      picks.appendChild(button(`${label} ×${x}`, () => { CZ.rlPick = { pick: id, n: null }; draw(); }, 'chip' + (CZ.rlPick.pick === id ? ' on' : '')));
    }
    const nums = el('div', 'rl-nums');
    for (let n = 0; n <= 36; n++) {
      const on = CZ.rlPick.pick === 'num' && CZ.rlPick.n === n;
      nums.appendChild(button(String(n), () => { CZ.rlPick = { pick: 'num', n }; draw(); }, `rl-num ${rlColor(n)}${on ? ' on' : ''}`, `Sadece ${n} (×36)`));
    }
    picks.appendChild(nums);
  };
  draw();
  body.appendChild(picks);
  body.appendChild(betEl());
  const act = el('div', 'cz-actions');
  act.appendChild(button('🎡 Çevir', () => play(async () => {
    const r = await czEmit('casino', { game: 'roulette', bet: CZ.bet, ...CZ.rlPick });
    if (r.error) return toast(r.error);
    res.className = 'cz-result';
    res.textContent = '';
    for (let i = 0; i < 14; i++) {
      const n = Math.floor(Math.random() * 37);
      wheel.className = 'rl-ball spin ' + rlColor(n);
      wheel.textContent = n;
      beep(300 + i * 20, 0.03);
      await sleep(60 + i * 12);
    }
    wheel.className = 'rl-ball ' + r.result.color;
    wheel.textContent = r.result.num;
    showResult(res, r.net, r.net > 0 ? `🎉 ${r.result.num} geldi!` : `${r.result.num} geldi`);
  }), 'btn-primary'));
  body.appendChild(act);
  body.appendChild(el('p', 'hint', 'Bir renk/aralık ya da tek bir sayı seç. Sayı tutturmak 36 katı öder.'));
}

/* ---------------- Slot ---------------- */
const SLOT_SYMS = ['🍒', '🍋', '🍇', '🔔', '⭐', '💎', '7️⃣'];
const SLOT_PAY = [['🍒🍒🍒', 6], ['🍋🍋🍋', 9], ['🍇🍇🍇', 12], ['🔔🔔🔔', 25], ['⭐⭐⭐', 50], ['💎💎💎', 120], ['7️⃣7️⃣7️⃣', 500]];
function slotTab(body) {
  const reels = el('div', 'slot-reels');
  const cells = [0, 1, 2].map((i) => {
    const c = el('div', 'slot-reel', SLOT_SYMS[i]);
    reels.appendChild(c);
    return c;
  });
  body.appendChild(reels);
  const res = resultEl();
  body.appendChild(res);
  body.appendChild(betEl());
  const act = el('div', 'cz-actions');
  act.appendChild(button('🎰 Çevir', () => play(async () => {
    const r = await czEmit('casino', { game: 'slot', bet: CZ.bet });
    if (r.error) return toast(r.error);
    res.className = 'cz-result';
    res.textContent = '';
    cells.forEach((c) => c.classList.add('spin'));
    for (let step = 0; step < 24; step++) {
      cells.forEach((c, i) => {
        if (step < 10 + i * 6) c.textContent = SLOT_SYMS[Math.floor(Math.random() * SLOT_SYMS.length)];
        else if (c.classList.contains('spin')) {
          c.textContent = r.result.reels[i];
          c.classList.remove('spin');
          beep(500 + i * 120, 0.06);
        }
      });
      await sleep(70);
    }
    showResult(res, r.net, r.net > 0 ? '🎉 Üçü aynı!' : r.net === 0 ? '✌️ İkisi aynı, bahis geri' : 'Olmadı');
  }), 'btn-primary'));
  body.appendChild(act);
  const pay = el('div', 'slot-pay');
  for (const [s, x] of SLOT_PAY) pay.appendChild(el('span', null, `${s} ×${x}`));
  pay.appendChild(el('span', null, 'İki aynı = bahis geri'));
  body.appendChild(pay);
}

/* ---------------- Zar ---------------- */
const DIE = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
function diceTab(body) {
  const dice = el('div', 'dice-row');
  const d1 = el('div', 'die', '⚀');
  const d2 = el('div', 'die', '⚀');
  dice.append(d1, d2);
  body.appendChild(dice);
  const res = resultEl();
  body.appendChild(res);
  body.appendChild(betEl());
  const act = el('div', 'cz-actions');
  const roll = (pick) => play(async () => {
    const r = await czEmit('casino', { game: 'dice', bet: CZ.bet, pick });
    if (r.error) return toast(r.error);
    res.className = 'cz-result';
    res.textContent = '';
    for (let i = 0; i < 12; i++) {
      d1.textContent = DIE[Math.floor(Math.random() * 6)];
      d2.textContent = DIE[Math.floor(Math.random() * 6)];
      d1.classList.toggle('shake');
      await sleep(70);
    }
    d1.textContent = DIE[r.result.dice[0] - 1];
    d2.textContent = DIE[r.result.dice[1] - 1];
    showResult(res, r.net, `Toplam ${r.result.sum}`);
  });
  act.appendChild(button('⬇️ 7\'den küçük (×2,3)', () => roll('under'), 'btn-primary'));
  act.appendChild(button('🎯 Tam 7 (×5,5)', () => roll('seven'), 'btn-primary'));
  act.appendChild(button('⬆️ 7\'den büyük (×2,3)', () => roll('over'), 'btn-primary'));
  body.appendChild(act);
  body.appendChild(el('p', 'hint', 'İki zar atılır. Toplamın 7\'den küçük, tam 7 ya da büyük olacağını tahmin et.'));
}

/* ---------------- Yazı-Tura ---------------- */
function coinTab(body) {
  const coin = el('div', 'coin', '🪙');
  body.appendChild(coin);
  const res = resultEl();
  body.appendChild(res);
  body.appendChild(betEl());
  const act = el('div', 'cz-actions');
  const flip = (pick) => play(async () => {
    const r = await czEmit('casino', { game: 'coin', bet: CZ.bet, pick });
    if (r.error) return toast(r.error);
    res.className = 'cz-result';
    res.textContent = '';
    coin.classList.add('flip');
    for (let i = 0; i < 8; i++) {
      coin.textContent = i % 2 ? 'YAZI' : 'TURA';
      await sleep(90);
    }
    coin.classList.remove('flip');
    coin.textContent = r.result.side === 'heads' ? 'YAZI' : 'TURA';
    showResult(res, r.net, r.result.side === 'heads' ? 'Yazı geldi' : 'Tura geldi');
  });
  act.appendChild(button('YAZI (×2)', () => flip('heads'), 'btn-primary'));
  act.appendChild(button('TURA (×2)', () => flip('tails'), 'btn-primary'));
  body.appendChild(act);
}

/* ---------------- Düello (oyuncuya karşı) ---------------- */
function duelTab(body) {
  const ch = S.view.type === 'channel' ? chatChannel(S.view.id) : null;
  body.appendChild(el('p', null, 'Ortaya para koy; sohbette bir düello kartı açılır. Biri kabul ederse aynı parayı koyar ve yazı-tura atılır: kazanan ikisinin parasını da alır. 3 dakika içinde kimse kabul etmezse paran geri gelir.'));
  body.appendChild(betEl());
  const act = el('div', 'cz-actions');
  const b = button(ch ? `⚔️ #${ch.name} kanalında düello aç` : 'Önce bir kanala geç', () => {
    if (!ch) return;
    S.socket.emit('game-new', { channel: ch.id, type: 'duel', bet: CZ.bet });
    closeCasino();
  }, 'btn-primary');
  b.disabled = !ch;
  act.appendChild(b);
  body.appendChild(act);
}
// Sohbetteki düello kartı
GAME_RENDER.duel = (msg, body) => {
  const g = msg.game;
  body.appendChild(el('div', 'duel-pot', `💰 ${fmt(g.bet)} ₺`));
  if (g.cancelled) {
    body.appendChild(el('div', 'g-status', 'İptal edildi — para iade edildi.'));
    return;
  }
  if (!g.over) {
    body.appendChild(el('div', 'g-status', `${g.by} meydan okuyor! Kabul eden aynı parayı koyar.`));
    const t = el('div', 'hint');
    t.dataset.ends = g.endsAt - S.serverOffset;
    body.appendChild(t);
    if (g.by !== S.myName) body.appendChild(button(`⚔️ Kabul et (${fmt(g.bet)} ₺)`, () => gameAct(msg, { action: 'accept' }), 'btn-primary'));
    return;
  }
  body.appendChild(el('div', 'hint', `${g.by} (YAZI)  vs  ${g.rival} (TURA)`));
  body.appendChild(el('div', 'g-status', `🪙 ${g.side === 'heads' ? 'Yazı' : 'Tura'} geldi — 🏆 ${g.winner} ${fmt(g.bet * 2)} ₺ aldı!`));
};

/* ---------------- Sıralama ---------------- */
function rankTab(body) {
  const me = CZ.top.find((r) => r.name.toLocaleLowerCase('tr') === S.myName.toLocaleLowerCase('tr'));
  const online = new Set(S.users.map((u) => u.name.toLocaleLowerCase('tr')));
  const table = el('div', 'rank-table');
  const head = el('div', 'rank-row head');
  for (const h of ['#', 'Oyuncu', 'Para', 'Kâr / zarar', 'Oyun', 'En büyük kazanç']) head.appendChild(el('span', null, h));
  table.appendChild(head);
  CZ.top.forEach((r, i) => {
    const row = el('div', 'rank-row' + (r === me ? ' me' : ''));
    const net = r.won - r.lost;
    row.append(
      el('span', 'rank-pos', ['🥇', '🥈', '🥉'][i] || String(i + 1)),
      el('span', 'rank-name', (online.has(r.name.toLocaleLowerCase('tr')) ? '🟢 ' : '') + r.name),
      el('span', 'rank-bal', fmt(r.balance) + ' ₺'),
      el('span', net >= 0 ? 'up' : 'down', (net >= 0 ? '+' : '−') + fmt(Math.abs(net))),
      el('span', null, fmt(r.played)),
      el('span', null, r.best ? '+' + fmt(r.best) : '—'),
    );
    table.appendChild(row);
  });
  if (!CZ.top.length) table.appendChild(el('p', 'hint', 'Henüz kimse oynamadı.'));
  body.appendChild(table);
  body.appendChild(el('p', 'hint', `Herkes ${fmt(CZ.START)} ₺ ile başlar. Paran biterse her gün 🎁 ${fmt(CZ.DAILY)} ₺ bonus alabilirsin. Mini oyunları (XOX, bilgi yarışması…) kazanmak da 100 ₺ kazandırır.`));
}
