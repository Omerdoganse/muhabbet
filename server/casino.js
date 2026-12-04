// Kumarhane oyunları (oyun parasıyla): Blackjack, Rulet, Slot, Zar, Yazı-Tura
// Tüm sonuçlar sunucuda, güvenli rastgele sayıyla belirlenir; istemci sadece seçim gönderir.
const crypto = require('crypto');

const rnd = (n) => crypto.randomInt(n);

/* ---------------- Blackjack (21) ---------------- */
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SUITS = ['♠', '♥', '♦', '♣'];
// 6 desteli bir ayakkabıdan çekilmiş gibi: her kart bağımsız rastgele
const card = () => ({ r: RANKS[rnd(13)], s: SUITS[rnd(4)] });
function total(cards) {
  let t = 0;
  let aces = 0;
  for (const c of cards) {
    if (c.r === 'A') { t += 11; aces++; } else t += ['J', 'Q', 'K'].includes(c.r) ? 10 : Number(c.r);
  }
  while (t > 21 && aces) { t -= 10; aces--; }
  return t;
}
const isBJ = (cards) => cards.length === 2 && total(cards) === 21;

/* ---------------- Rulet (tek sıfırlı) ---------------- */
const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const ROULETTE = {
  red: { x: 2, win: (n) => RED.has(n) },
  black: { x: 2, win: (n) => n > 0 && !RED.has(n) },
  even: { x: 2, win: (n) => n > 0 && n % 2 === 0 },
  odd: { x: 2, win: (n) => n % 2 === 1 },
  low: { x: 2, win: (n) => n >= 1 && n <= 18 },
  high: { x: 2, win: (n) => n >= 19 },
  dozen1: { x: 3, win: (n) => n >= 1 && n <= 12 },
  dozen2: { x: 3, win: (n) => n >= 13 && n <= 24 },
  dozen3: { x: 3, win: (n) => n >= 25 },
  num: { x: 36, win: (n, pick) => n === pick },
};

/* ---------------- Slot ---------------- */
// Ağırlık = makarada ne sıklıkla çıktığı; x = üçü aynı gelince kaç katı
const SLOT = [
  { s: '🍒', w: 30, x: 6 },
  { s: '🍋', w: 25, x: 9 },
  { s: '🍇', w: 20, x: 12 },
  { s: '🔔', w: 12, x: 25 },
  { s: '⭐', w: 7, x: 50 },
  { s: '💎', w: 4, x: 120 },
  { s: '7️⃣', w: 2, x: 500 },
];
const SLOT_W = SLOT.reduce((a, b) => a + b.w, 0);
function spinReel() {
  let r = rnd(SLOT_W);
  for (const x of SLOT) {
    if (r < x.w) return x;
    r -= x.w;
  }
  return SLOT[0];
}
function slotPayout(reels) {
  const [a, b, c] = reels;
  if (a.s === b.s && b.s === c.s) return a.x;
  // İki aynı sembol (yan yana olmasa da): bahis geri gelir
  if (a.s === b.s || b.s === c.s || a.s === c.s) return 1;
  return 0;
}

module.exports = function setupCasino({ io, wallet }) {
  const hands = new Map(); // isim -> blackjack eli

  // Büyük kazançları herkese duyur
  const news = (text) => io.emit('casino-news', text);
  const bigWin = (name, game, net) => { if (net >= 5000) news(`🎉 ${name} ${game} oyununda ${net.toLocaleString('tr')} ₺ kazandı!`); };

  function bjPublic(h) {
    return {
      bet: h.bet,
      player: h.player,
      dealer: h.done ? h.dealer : [h.dealer[0], null], // ikinci kart el bitene kadar kapalı
      pTotal: total(h.player),
      dTotal: h.done ? total(h.dealer) : total([h.dealer[0]]),
      canDouble: !h.done && h.player.length === 2,
      done: h.done,
      result: h.result || null,
      payout: h.payout || 0,
    };
  }
  function bjFinish(name, h, result, payout) {
    h.done = true;
    h.result = result;
    h.payout = payout;
    hands.delete(name);
    wallet.settle(name, h.bet, payout);
    bigWin(name, 'Blackjack', payout - h.bet);
  }
  function dealerPlay(name, h) {
    while (total(h.dealer) < 17) h.dealer.push(card());
    const p = total(h.player);
    const d = total(h.dealer);
    if (d > 21 || p > d) bjFinish(name, h, 'win', h.bet * 2);
    else if (p === d) bjFinish(name, h, 'push', h.bet);
    else bjFinish(name, h, 'lose', 0);
  }

  function blackjack(name, { action, bet } = {}) {
    let h = hands.get(name);
    if (action === 'state') return { hand: h ? bjPublic(h) : null };
    if (action === 'deal') {
      if (h) return { error: 'Önce bu eli bitir.' };
      bet = Math.floor(Number(bet));
      const err = wallet.take(name, bet);
      if (err) return { error: err };
      h = { bet, player: [card(), card()], dealer: [card(), card()], done: false };
      hands.set(name, h);
      if (isBJ(h.player) || isBJ(h.dealer)) {
        if (isBJ(h.player) && isBJ(h.dealer)) bjFinish(name, h, 'push', bet);
        else if (isBJ(h.player)) bjFinish(name, h, 'blackjack', Math.floor(bet * 2.5)); // blackjack 3:2 öder
        else bjFinish(name, h, 'lose', 0);
      }
      return { hand: bjPublic(h) };
    }
    if (!h) return { error: 'Açık bir elin yok.' };
    if (action === 'hit') {
      h.player.push(card());
      const t = total(h.player);
      if (t > 21) bjFinish(name, h, 'bust', 0);
      else if (t === 21) dealerPlay(name, h);
      return { hand: bjPublic(h) };
    }
    if (action === 'stand') {
      dealerPlay(name, h);
      return { hand: bjPublic(h) };
    }
    if (action === 'double') {
      if (h.player.length !== 2) return { error: 'Sadece ilk iki kartta ikiye katlayabilirsin.' };
      const err = wallet.take(name, h.bet);
      if (err) return { error: err };
      h.bet *= 2;
      h.player.push(card());
      if (total(h.player) > 21) bjFinish(name, h, 'bust', 0);
      else dealerPlay(name, h);
      return { hand: bjPublic(h) };
    }
    return { error: 'Geçersiz hamle.' };
  }

  /* ---------------- 🃏 Ortak Blackjack masası ---------------- */
  // Tek bir masa: en fazla 5 kişi oturur, herkes aynı kasaya karşı oynar, masaya bakan herkes canlı görür.
  // Akış: bahisler (ilk bahisten sonra 15 sn) → herkese kart → sırayla oynanır (kişi başı 20 sn) → kasa açar → sonuç (6 sn)
  const T_MAX = 5;
  const BET_MS = 15000;
  const TURN_MS = 20000;
  const RESULT_MS = 6000;
  const DEALER_STEP = 800;
  const T = { phase: 'waiting', seats: [], dealer: [], turn: -1, deadline: 0, timer: null };
  const seatOf = (name) => T.seats.find((s) => s.name === name);
  const inRound = (s) => s.bet > 0 && s.cards.length > 0;

  function tPublic() {
    const hide = T.phase === 'playing';
    return {
      phase: T.phase,
      max: T_MAX,
      seats: T.seats.map((s) => ({
        name: s.name, bet: s.bet, cards: s.cards, total: s.cards.length ? total(s.cards) : null,
        status: s.status, result: s.result, payout: s.payout, away: s.away,
      })),
      dealer: hide ? [T.dealer[0], null] : T.dealer,
      dTotal: T.dealer.length ? (hide ? total([T.dealer[0]]) : total(T.dealer)) : null,
      turn: T.turn >= 0 ? T.seats[T.turn]?.name || null : null,
      deadline: T.deadline,
    };
  }
  const tSend = () => io.to('bjt').emit('bjt', tPublic());
  function tTimer(ms, fn) {
    clearTimeout(T.timer);
    T.deadline = ms ? Date.now() + ms : 0;
    T.timer = ms ? setTimeout(fn, ms) : null;
  }

  function tDeal() {
    const players = T.seats.filter((s) => s.bet > 0);
    if (!players.length) { T.phase = 'waiting'; tTimer(0); return tSend(); }
    T.phase = 'playing';
    T.dealer = [card(), card()];
    for (const s of players) {
      s.cards = [card(), card()];
      s.status = isBJ(s.cards) ? 'bj' : 'play';
    }
    // Kasa blackjack yaptıysa el hemen biter
    if (isBJ(T.dealer)) return tSettle();
    tNext(-1);
  }
  // Sıradaki oyuncuya geç; kimse kalmadıysa kasa oynar
  function tNext(from) {
    for (let i = from + 1; i < T.seats.length; i++) {
      const s = T.seats[i];
      if (!inRound(s) || s.status !== 'play') continue;
      T.turn = i;
      if (s.away) { s.status = 'stand'; continue; } // masadan kalkan otomatik durur
      tTimer(TURN_MS, () => tAct(s.name, 'stand'));
      return tSend();
    }
    tDealer();
  }
  function tDealer() {
    T.phase = 'dealer';
    T.turn = -1;
    tTimer(0);
    tSend();
    const alive = T.seats.some((s) => inRound(s) && s.status === 'stand');
    const step = () => {
      if (alive && total(T.dealer) < 17) {
        T.dealer.push(card());
        tSend();
        T.timer = setTimeout(step, DEALER_STEP);
      } else tSettle();
    };
    T.timer = setTimeout(step, DEALER_STEP);
  }
  function tSettle() {
    T.phase = 'result';
    T.turn = -1;
    const d = total(T.dealer);
    const dealerBJ = isBJ(T.dealer);
    for (const s of T.seats) {
      if (!inRound(s)) continue;
      const p = total(s.cards);
      let result, payout;
      if (s.status === 'bj') [result, payout] = dealerBJ ? ['push', s.bet] : ['blackjack', Math.floor(s.bet * 2.5)];
      else if (dealerBJ) [result, payout] = ['lose', 0];
      else if (s.status === 'bust') [result, payout] = ['bust', 0];
      else if (d > 21 || p > d) [result, payout] = ['win', s.bet * 2];
      else if (p === d) [result, payout] = ['push', s.bet];
      else [result, payout] = ['lose', 0];
      s.result = result;
      s.payout = payout;
      wallet.settle(s.name, s.bet, payout);
      bigWin(s.name, 'Blackjack masası', payout - s.bet);
    }
    tTimer(RESULT_MS, tReset);
    tSend();
  }
  function tReset() {
    T.seats = T.seats.filter((s) => !s.away);
    for (const s of T.seats) Object.assign(s, { bet: 0, cards: [], status: 'wait', result: null, payout: 0 });
    T.dealer = [];
    T.phase = 'waiting';
    T.turn = -1;
    tTimer(0);
    tSend();
  }

  function tAct(name, action, bet) {
    const s = seatOf(name);
    if (action === 'bet') {
      if (!s) return { error: 'Önce masaya otur.' };
      if (T.phase !== 'waiting') return { error: 'El devam ediyor, bir sonrakini bekle.' };
      if (s.bet) return { error: 'Bahsini zaten koydun.' };
      bet = Math.floor(Number(bet));
      const err = wallet.take(name, bet);
      if (err) return { error: err };
      s.bet = bet;
      s.status = 'bet';
      // Oturan herkes bahis koyduysa hemen dağıt, yoksa ilk bahisten 15 sn sonra
      if (T.seats.every((x) => x.bet > 0 || x.away)) { tTimer(0); tDeal(); }
      else {
        if (!T.deadline) tTimer(BET_MS, tDeal);
        tSend();
      }
      return { ok: true };
    }
    if (T.phase !== 'playing' || !s || T.seats[T.turn] !== s) return { error: 'Sıra sende değil.' };
    if (action === 'hit') {
      s.cards.push(card());
      const t = total(s.cards);
      if (t > 21) s.status = 'bust';
      else if (t === 21) s.status = 'stand';
    } else if (action === 'stand') {
      s.status = 'stand';
    } else if (action === 'double') {
      if (s.cards.length !== 2) return { error: 'Sadece ilk iki kartta ikiye katlayabilirsin.' };
      const err = wallet.take(name, s.bet);
      if (err) return { error: err };
      s.bet *= 2;
      s.cards.push(card());
      s.status = total(s.cards) > 21 ? 'bust' : 'stand';
    } else return { error: 'Geçersiz hamle.' };
    if (s.status === 'play') { tTimer(TURN_MS, () => tAct(name, 'stand')); tSend(); }
    else tNext(T.turn);
    return { ok: true };
  }
  function tSit(name, socket) {
    let s = seatOf(name);
    if (s) {
      s.sid = socket.id;
      s.away = false;
    } else {
      if (T.seats.length >= T_MAX) return { error: `Masa dolu (en fazla ${T_MAX} kişi). Boşalınca otur.` };
      s = { name, sid: socket.id, bet: 0, cards: [], status: 'wait', result: null, payout: 0, away: false };
      T.seats.push(s);
    }
    socket.data.bjtName = name;
    socket.join('bjt');
    tSend();
    return { ok: true };
  }
  function tStand(name) {
    const i = T.seats.findIndex((s) => s.name === name);
    if (i < 0) return { ok: true };
    const s = T.seats[i];
    if (T.phase !== 'waiting') {
      // El sürerken kalkan: eli otomatik "dur" sayılır, el bitince koltuk boşalır (sıra karışmasın diye hemen silinmez)
      s.away = true;
      if (T.phase === 'playing' && T.turn === i && s.status === 'play') tAct(name, 'stand');
      else tSend();
      return { ok: true };
    }
    if (s.bet && T.phase === 'waiting') wallet.give(name, s.bet); // dağıtılmamış bahis iade
    T.seats.splice(i, 1);
    if (T.phase === 'waiting') {
      if (!T.seats.some((x) => x.bet > 0)) tTimer(0);
      else if (T.seats.every((x) => x.bet > 0 || x.away)) { tTimer(0); return tDeal(), { ok: true }; }
    }
    tSend();
    return { ok: true };
  }

  // Tek seferlik oyunlar: bahsi al, sonucu çek, kazancı öde
  function instant(name, { game, bet, pick, n } = {}) {
    bet = Math.floor(Number(bet));
    let result;
    let x = 0;
    if (game === 'roulette') {
      const rule = ROULETTE[pick];
      n = Number(n);
      if (!rule || (pick === 'num' && !(Number.isInteger(n) && n >= 0 && n <= 36))) return { error: 'Geçersiz bahis.' };
      const err = wallet.take(name, bet);
      if (err) return { error: err };
      const num = rnd(37);
      result = { num, color: num === 0 ? 'green' : RED.has(num) ? 'red' : 'black' };
      if (rule.win(num, n)) x = rule.x;
    } else if (game === 'slot') {
      const err = wallet.take(name, bet);
      if (err) return { error: err };
      const reels = [spinReel(), spinReel(), spinReel()];
      result = { reels: reels.map((r) => r.s) };
      x = slotPayout(reels);
    } else if (game === 'dice') {
      if (!['under', 'seven', 'over'].includes(pick)) return { error: 'Geçersiz bahis.' };
      const err = wallet.take(name, bet);
      if (err) return { error: err };
      const d = [rnd(6) + 1, rnd(6) + 1];
      const sum = d[0] + d[1];
      result = { dice: d, sum };
      if (pick === 'under' && sum < 7) x = 2.3;
      if (pick === 'over' && sum > 7) x = 2.3;
      if (pick === 'seven' && sum === 7) x = 5.5;
    } else if (game === 'coin') {
      if (!['heads', 'tails'].includes(pick)) return { error: 'Geçersiz bahis.' };
      const err = wallet.take(name, bet);
      if (err) return { error: err };
      const side = rnd(2) ? 'heads' : 'tails';
      result = { side };
      if (side === pick) x = 2;
    } else return { error: 'Bilinmeyen oyun.' };
    const payout = Math.floor(bet * x);
    wallet.settle(name, bet, payout);
    bigWin(name, { roulette: 'Rulet', slot: 'Slot', dice: 'Zar', coin: 'Yazı-Tura' }[game], payout - bet);
    return { ok: true, result, payout, net: payout - bet };
  }

  return {
    register(socket, me) {
      const reply = (ack, r) => typeof ack === 'function' && ack(r);
      socket.on('wallet-get', (ack) => {
        const u = me();
        if (u) reply(ack, { me: wallet.get(u.name), top: wallet.top(), START: wallet.START, DAILY: wallet.DAILY });
      });
      socket.on('wallet-daily', (ack) => {
        const u = me();
        if (u) reply(ack, wallet.daily(u.name));
      });
      socket.on('casino', (data, ack) => {
        const u = me();
        if (u) reply(ack, instant(u.name, data));
      });
      socket.on('bj', (data, ack) => {
        const u = me();
        if (u) reply(ack, blackjack(u.name, data));
      });
      // Ortak masa: izlemeye başla/bırak, otur/kalk, bahis ve hamleler
      socket.on('bjt-watch', (on, ack) => {
        if (on) socket.join('bjt');
        else if (!seatOf(socket.data.bjtName || '')) socket.leave('bjt');
        reply(ack, tPublic());
      });
      socket.on('bjt', ({ action, bet } = {}, ack) => {
        const u = me();
        if (!u) return;
        if (action === 'sit') return reply(ack, tSit(u.name, socket));
        if (action === 'leave') return reply(ack, tStand(u.name));
        reply(ack, tAct(u.name, action, bet));
      });
      socket.on('disconnect', () => {
        const name = socket.data.bjtName;
        const s = name && seatOf(name);
        if (s && s.sid === socket.id) tStand(name); // yeniden bağlanıp başka soketten oturduysa dokunma
      });
    },
  };
};

// Test için dışarı açılanlar
module.exports.internals = { total, slotPayout, SLOT, spinReel, ROULETTE };
