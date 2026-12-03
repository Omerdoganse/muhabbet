// Sohbet içi mini oyunlar: XOX, refleks yarışı, bilgi yarışması, kelime zinciri, çiz-tahmin et.
// Her oyun bir sohbet mesajıdır (msg.game); kurallar ve puanlar sunucuda işler (hile yapılamaz),
// her değişiklik "msg-update" ile herkese gönderilir.

const crypto = require('crypto');

const TRIVIA = [
  { q: 'Minecraft\'ta Creeper patlayınca ne olur?', a: ['Yanar', 'Patlar ve blokları yok eder', 'Işınlanır', 'Kaybolur'], c: 1 },
  { q: 'Valorant hangi şirketin oyunudur?', a: ['Valve', 'Epic Games', 'Riot Games', 'Blizzard'], c: 2 },
  { q: 'CS2\'de bombayı hangi takım kurar?', a: ['Terörist', 'Anti-Terörist', 'İkisi de', 'Hiçbiri'], c: 0 },
  { q: 'Super Mario\'nun kardeşinin adı nedir?', a: ['Wario', 'Luigi', 'Toad', 'Yoshi'], c: 1 },
  { q: 'League of Legends\'ta haritanın adı nedir?', a: ['Dust II', 'Summoner\'s Rift', 'Erangel', 'Haven'], c: 1 },
  { q: 'Fortnite\'ta oyuncular haritaya neyle iner?', a: ['Paraşüt/Planör', 'Helikopter', 'Tekne', 'Roket'], c: 0 },
  { q: 'GTA oyunlarının yapımcısı kimdir?', a: ['Ubisoft', 'Rockstar Games', 'EA', 'Bethesda'], c: 1 },
  { q: 'Pokémon serisindeki sarı elektrik Pokémon\'u hangisidir?', a: ['Charmander', 'Squirtle', 'Pikachu', 'Bulbasaur'], c: 2 },
  { q: 'Türkiye\'nin başkenti neresidir?', a: ['İstanbul', 'İzmir', 'Ankara', 'Bursa'], c: 2 },
  { q: 'Dünyanın en büyük okyanusu hangisidir?', a: ['Atlas', 'Hint', 'Arktik', 'Pasifik'], c: 3 },
  { q: 'Bir yılda kaç hafta vardır (yaklaşık)?', a: ['48', '52', '56', '60'], c: 1 },
  { q: 'Güneş sistemindeki en büyük gezegen hangisidir?', a: ['Satürn', 'Jüpiter', 'Neptün', 'Dünya'], c: 1 },
  { q: 'Futbolda bir takım sahaya kaç oyuncuyla çıkar?', a: ['9', '10', '11', '12'], c: 2 },
  { q: '"Yüzüklerin Efendisi"ndeki yüzüğü taşıyan hobbit kimdir?', a: ['Sam', 'Frodo', 'Merry', 'Bilbo'], c: 1 },
  { q: 'Harry Potter\'ın okuduğu okulun adı nedir?', a: ['Hogwarts', 'Durmstrang', 'Beauxbatons', 'Narnia'], c: 0 },
  { q: 'Iron Man\'in gerçek adı nedir?', a: ['Steve Rogers', 'Bruce Wayne', 'Tony Stark', 'Peter Parker'], c: 2 },
  { q: 'Su kaç derecede kaynar (deniz seviyesinde)?', a: ['90°C', '100°C', '110°C', '120°C'], c: 1 },
  { q: 'Bir bayt kaç bittir?', a: ['4', '8', '16', '32'], c: 1 },
  { q: 'Hangisi bir programlama dili değildir?', a: ['Python', 'JavaScript', 'HTML', 'C++'], c: 2 },
  { q: 'İstanbul\'u iki kıtaya ayıran boğaz hangisidir?', a: ['Çanakkale', 'İstanbul Boğazı', 'Cebelitarık', 'Hürmüz'], c: 1 },
  { q: 'Gökkuşağında kaç renk vardır?', a: ['5', '6', '7', '8'], c: 2 },
  { q: 'Satrançta hangi taş yalnızca çapraz gider?', a: ['Kale', 'At', 'Fil', 'Vezir'], c: 2 },
  { q: 'Among Us\'ta hainlere ne denir?', a: ['Impostor', 'Traitor', 'Hunter', 'Shadow'], c: 0 },
  { q: 'Rocket League\'de arabalar neyle oynar?', a: ['Basketbol', 'Futbol topu', 'Hokey diski', 'Tenis topu'], c: 1 },
  { q: 'Tetris\'te bloklar nereden düşer?', a: ['Aşağıdan', 'Yandan', 'Yukarıdan', 'Ortadan'], c: 2 },
  { q: 'Hangisi bir Nintendo konsoludur?', a: ['PlayStation', 'Xbox', 'Switch', 'Steam Deck'], c: 2 },
  { q: 'En hızlı kara hayvanı hangisidir?', a: ['Aslan', 'Çita', 'At', 'Tavşan'], c: 1 },
  { q: 'Mona Lisa tablosunu kim yaptı?', a: ['Picasso', 'Van Gogh', 'Leonardo da Vinci', 'Michelangelo'], c: 2 },
  { q: 'Kaç saniye bir dakikadır?', a: ['50', '60', '100', '30'], c: 1 },
  { q: 'Hangi gezegen "Kızıl Gezegen" olarak bilinir?', a: ['Venüs', 'Mars', 'Merkür', 'Uranüs'], c: 1 },
];

const DRAW_WORDS = ['kedi', 'köpek', 'ev', 'araba', 'güneş', 'pizza', 'gitar', 'balık', 'uçak', 'ağaç', 'telefon',
  'dondurma', 'robot', 'kale', 'kılıç', 'top', 'gözlük', 'şemsiye', 'saat', 'bisiklet', 'kalp', 'yıldız', 'bulut',
  'kitap', 'kupa', 'roket', 'muz', 'elma', 'kar tanesi', 'gemi', 'tren', 'çiçek', 'balon', 'pasta', 'ejderha',
  'hayalet', 'taç', 'şapka', 'ayakkabı', 'kamera', 'kulaklık', 'oyun kolu', 'köprü', 'dağ', 'deniz', 'yılan'];

const TYPES = ['xox', 'reflex', 'trivia', 'word', 'draw', 'duel'];
const REWARD = 100; // mini oyun kazananına verilen oyun parası
const DUEL_WAIT = 3 * 60 * 1000; // düello bu kadar sürede kabul edilmezse para iade edilir
const norm = (s) => String(s || '').toLocaleLowerCase('tr').replace(/\s+/g, ' ').trim();
const shuffle = (arr) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const XOX_LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];

module.exports = function setupGames({ io, history, pushMessage, newMessage, isText, cleanText, wallet }) {
  const games = new Map(); // mesaj kimliği -> { msg, priv, timers }

  const update = (g) => io.emit('msg-update', g.msg);
  const later = (g, ms, fn) => g.timers.push(setTimeout(fn, ms));
  function finish(g) {
    g.timers.forEach(clearTimeout);
    g.timers = [];
    g.msg.game.over = true;
    rewards(g);
    update(g);
    setTimeout(() => games.delete(g.msg.id), 10 * 60 * 1000);
  }

  // Mini oyun kazananlarına oyun parası (tek başına oynayıp para kasılmasın diye en az 2 kişi gerekir)
  function rewards(g) {
    const game = g.msg.game;
    const prize = {};
    const add = (name, n) => { if (name) prize[name] = (prize[name] || 0) + n; };
    const best = (scores) => {
      const list = Object.entries(scores || {}).sort((a, b) => b[1] - a[1]);
      return list.length >= 2 && list[0][1] > list[1][1] ? list[0][0] : null;
    };
    if (game.type === 'xox' && game.winner && game.winner !== 'draw' && game.O) add(game.winner, REWARD);
    if (game.type === 'reflex' && game.results.length >= 2 && !game.results[0].early) add(game.results[0].name, REWARD);
    if (game.type === 'trivia' || game.type === 'word') add(best(game.scores), REWARD);
    if (game.type === 'draw' && game.winner) {
      add(game.winner, REWARD);
      add(game.drawer, REWARD / 2);
    }
    for (const [name, n] of Object.entries(prize)) wallet.give(name, n);
    if (Object.keys(prize).length) game.prize = prize;
  }

  /* --- Düello: iki oyuncu aynı parayı koyar, yazı-tura atılır, kazanan hepsini alır --- */
  function createDuel(u, socket, channel, bet) {
    bet = Math.floor(Number(bet));
    const err = wallet.take(u.name, bet);
    if (err) return socket.emit('game-error', err);
    const game = { type: 'duel', by: u.name, over: false, bet, rival: null, winner: null, side: null, endsAt: Date.now() + DUEL_WAIT };
    const msg = newMessage(u, channel, { game });
    const g = { msg, priv: {}, timers: [] };
    games.set(msg.id, g);
    pushMessage(channel, msg);
    // Kimse kabul etmezse parayı geri ver
    later(g, DUEL_WAIT, () => {
      wallet.give(game.by, bet);
      game.cancelled = true;
      finish(g);
    });
  }
  function acceptDuel(g, name, reply) {
    const game = g.msg.game;
    if (name === game.by) return reply({ error: 'Kendi düellonu kabul edemezsin 🙂' });
    const err = wallet.take(name, game.bet);
    if (err) return reply({ error: err });
    game.rival = name;
    game.side = crypto.randomInt(2) ? 'heads' : 'tails'; // yazı: açan, tura: kabul eden
    game.winner = game.side === 'heads' ? game.by : name;
    const loser = game.winner === name ? game.by : name;
    wallet.settle(game.winner, game.bet, game.bet * 2);
    wallet.settle(loser, game.bet, 0);
    finish(g);
    reply({ ok: true });
  }

  /* --- Oyun başlatma --- */
  function create(u, socket, channel, type, bet) {
    if (!isText(channel) || !TYPES.includes(type)) return;
    if (type === 'duel') return createDuel(u, socket, channel, bet);
    // Aynı kanalda aynı türden bitmemiş oyun varsa yenisini açma
    for (const g of games.values()) {
      if (g.msg.channel === channel && g.msg.game.type === type && !g.msg.game.over) return socket.emit('game-error', 'Bu kanalda zaten bu oyun oynanıyor.');
    }
    const game = { type, by: u.name, over: false };
    const priv = {};
    if (type === 'xox') Object.assign(game, { board: Array(9).fill(''), X: u.name, O: null, turn: 'X', winner: null });
    if (type === 'reflex') Object.assign(game, { phase: 'ready', results: [], goAt: null });
    if (type === 'trivia') {
      Object.assign(game, { round: 0, total: 5, q: null, endsAt: 0, reveal: null, answered: [], scores: {}, last: {} });
      priv.questions = shuffle(TRIVIA).slice(0, 5);
      priv.answers = {};
    }
    if (type === 'word') Object.assign(game, { words: [], scores: {}, endsAt: Date.now() + 90 * 1000, lastChar: null });
    if (type === 'draw') {
      priv.word = DRAW_WORDS[crypto.randomInt(DRAW_WORDS.length)];
      priv.strokes = [];
      Object.assign(game, {
        drawer: u.name, endsAt: Date.now() + 90 * 1000, guesses: [], winner: null, word: null,
        hint: priv.word.replace(/[^ ]/g, '_').split('').join(' '),
      });
    }
    const msg = newMessage(u, channel, { game });
    const g = { msg, priv, timers: [] };
    games.set(msg.id, g);
    pushMessage(channel, msg);

    if (type === 'reflex') {
      later(g, 2000 + crypto.randomInt(3000), () => {
        game.phase = 'go';
        game.goAt = Date.now();
        update(g);
        later(g, 4000, () => {
          game.phase = 'done';
          game.results.sort((a, b) => (a.early - b.early) || (a.ms - b.ms));
          finish(g);
        });
      });
    }
    if (type === 'trivia') nextQuestion(g);
    if (type === 'word') later(g, 90 * 1000, () => finish(g));
    if (type === 'draw') {
      socket.emit('game-secret', { msgId: msg.id, word: priv.word });
      later(g, 90 * 1000, () => {
        game.word = priv.word;
        finish(g);
      });
    }
  }

  function nextQuestion(g) {
    const game = g.msg.game;
    const q = g.priv.questions[game.round];
    game.round++;
    game.q = { text: q.q, options: q.a };
    game.reveal = null;
    game.answered = [];
    game.last = {};
    game.endsAt = Date.now() + 15 * 1000;
    g.priv.answers = {};
    update(g);
    later(g, 15 * 1000, () => revealQuestion(g));
  }
  function revealQuestion(g) {
    const game = g.msg.game;
    if (game.reveal !== null) return;
    const q = g.priv.questions[game.round - 1];
    game.reveal = q.c;
    // Doğru cevap 10 puan + hız bonusu (en fazla 5)
    for (const [name, a] of Object.entries(g.priv.answers)) {
      if (a.i !== q.c) {
        game.last[name] = 0;
        continue;
      }
      const pts = 10 + Math.max(0, Math.round(5 * (1 - (a.t - (game.endsAt - 15000)) / 15000)));
      game.scores[name] = (game.scores[name] || 0) + pts;
      game.last[name] = pts;
    }
    update(g);
    later(g, 4000, () => (game.round < game.total ? nextQuestion(g) : finish(g)));
  }

  /* --- Hamleler --- */
  function act(u, socket, { msgId, action, i, text } = {}, ack) {
    const reply = (r) => typeof ack === 'function' && ack(r);
    const g = games.get(msgId);
    if (!g || g.msg.game.over) return reply({ error: 'Oyun bitti.' });
    const game = g.msg.game;
    const name = u.name;

    if (game.type === 'xox' && action === 'move' && Number.isInteger(i) && i >= 0 && i < 9) {
      if (!game.O && name !== game.X) game.O = name; // ilk gelen rakip olur
      const mark = name === game.X ? 'X' : name === game.O ? 'O' : null;
      if (!mark) return reply({ error: 'Bu oyunda oyuncu değilsin.' });
      if (game.turn !== mark || game.board[i]) return reply({ error: 'Sıra sende değil.' });
      game.board[i] = mark;
      const win = XOX_LINES.find((l) => l.every((k) => game.board[k] === mark));
      if (win) {
        game.winner = name;
        game.line = win;
        finish(g);
        return reply({ ok: true });
      }
      if (game.board.every(Boolean)) {
        game.winner = 'draw';
        finish(g);
        return reply({ ok: true });
      }
      game.turn = mark === 'X' ? 'O' : 'X';
      update(g);
      return reply({ ok: true });
    }

    if (game.type === 'reflex' && action === 'tap') {
      if (game.results.some((r) => r.name === name)) return reply({ ok: true });
      if (game.phase === 'ready') game.results.push({ name, early: 1, ms: 0 }); // erken bastı
      else if (game.phase === 'go') game.results.push({ name, early: 0, ms: Date.now() - game.goAt });
      update(g);
      return reply({ ok: true });
    }

    if (game.type === 'trivia' && action === 'answer' && Number.isInteger(i)) {
      if (game.reveal !== null || g.priv.answers[name] || !game.q?.options[i]) return reply({ ok: true });
      g.priv.answers[name] = { i, t: Date.now() };
      game.answered.push(name);
      update(g);
      return reply({ ok: true });
    }

    if (game.type === 'word' && action === 'word') {
      const w = norm(text);
      if (!/^[a-zçğıöşü]{2,20}$/.test(w)) return reply({ error: 'Sadece harflerden oluşan 2-20 harfli bir kelime yaz.' });
      if (game.lastChar && w[0] !== game.lastChar) return reply({ error: `Kelime "${game.lastChar.toLocaleUpperCase('tr')}" harfiyle başlamalı.` });
      if (game.words.some((x) => x.w === w)) return reply({ error: 'Bu kelime zaten söylendi.' });
      game.words.push({ w, name });
      game.scores[name] = (game.scores[name] || 0) + 1;
      // "ğ" ile kelime başlamaz: son harf ğ ise bir önceki harfi kullan
      game.lastChar = w.at(-1) === 'ğ' ? w.at(-2) : w.at(-1);
      update(g);
      return reply({ ok: true });
    }

    if (game.type === 'draw' && action === 'guess') {
      if (name === game.drawer) return reply({ error: 'Çizen kişi tahmin edemez 🙂' });
      const guess = cleanText(text, 40);
      if (!guess) return reply({ ok: true });
      const ok = norm(guess) === norm(g.priv.word);
      game.guesses.push({ name, text: ok ? '✅ bildi!' : guess, ok });
      if (game.guesses.length > 30) game.guesses.shift();
      if (ok) {
        game.winner = name;
        game.word = g.priv.word;
        finish(g);
        return reply({ ok: true });
      }
      update(g);
      return reply({ ok: true });
    }

    if (game.type === 'draw' && action === 'secret') {
      return reply(name === game.drawer ? { word: g.priv.word } : { error: 'Sadece çizen görebilir.' });
    }
    if (game.type === 'duel' && action === 'accept') return acceptDuel(g, name, reply);
    if (action === 'end' && name === game.by) {
      if (game.type === 'draw') game.word = g.priv.word;
      if (game.type === 'duel') {
        wallet.give(game.by, game.bet); // kabul edilmeden iptal: para iade
        game.cancelled = true;
      }
      finish(g);
      return reply({ ok: true });
    }
    reply({ error: 'Geçersiz hamle.' });
  }

  /* --- Çizim çizgileri --- */
  function draw(u, { msgId, seg } = {}) {
    const g = games.get(msgId);
    if (!g || g.msg.game.over || g.msg.game.type !== 'draw' || u.name !== g.msg.game.drawer || !seg) return;
    let clean;
    if (seg.clear) clean = { clear: true };
    else {
      const p = Array.isArray(seg.p) ? seg.p.slice(0, 200) : [];
      if (!p.length || !p.every((pt) => Array.isArray(pt) && pt.length === 2 && pt.every((v) => typeof v === 'number' && v >= 0 && v <= 1))) return;
      clean = { p, c: /^#[0-9a-f]{6}$/i.test(seg.c) ? seg.c : '#3b3355', w: Math.min(20, Math.max(1, Number(seg.w) || 4)) };
    }
    if (clean.clear) g.priv.strokes = [];
    else if (g.priv.strokes.length < 4000) g.priv.strokes.push(clean);
    io.emit('game-draw', { msgId, seg: clean });
  }

  return {
    register(socket, me) {
      socket.on('game-new', ({ channel, type, bet } = {}) => {
        const u = me();
        if (u) create(u, socket, channel, type, bet);
      });
      socket.on('game-act', (data, ack) => {
        const u = me();
        if (u) act(u, socket, data, ack);
      });
      socket.on('game-draw', (data) => {
        const u = me();
        if (u) draw(u, data);
      });
      socket.on('game-strokes', (msgId, ack) => {
        if (typeof ack === 'function') ack(games.get(msgId)?.priv.strokes || []);
      });
    },
  };
};
