// Küfür filtresi: mesajlardaki küfürleri yıldızlar, küfürlü isimleri yakalar.
// Kelime kelime bakar; "s1k", "siiiik", "@mk" gibi yazımları da tanır.

// Tam olarak bu kelimeyse küfür (kısa ve başka kelimelerin içinde geçebilecekler)
const EXACT = new Set([
  'am', 'amk', 'amq', 'aq', 'amcık', 'mk', 'mq', 'oc', 'oç', 'pic', 'piç', 'got', 'göt', 'sg', 'sktr', 'siktr', 'skrm', 'sik',
  'yarram', 'pust', 'ibne', 'ipne', 'gavat', 'kahpe', 'fuck', 'shit', 'bitch', 'dick', 'puşt',
]);
// Kelime bunlarla başlıyorsa küfür (ekli halleri de yakalansın: "siktir", "orospunun")
const PREFIX = [
  'sik', 'amın', 'orospu', 'orosbu', 'orspu', 'oruspu', 'yarak', 'dalyarak', 'amcik', 'amina', 'aminak', 'amini', 'amk',
  'pezeven', 'kahpe', 'kaltak', 'gavat', 'yavsak', 'ibne', 'ipne', 'pust', 'serefsiz', 'gerizekal', 'piclik', 'picler',
  'gotver', 'gotlek', 'gotun', 'gotunu', 'fuck', 'motherfuck', 'bitch', 'shit', 'pezeveng', 'sürtük', 'surtuk', 'kancik',
];
// Kelimenin herhangi bir yerinde geçiyorsa küfür (bitişik yazılanlar: "ananısikeyim")
// (tekrar eden harfler tek yazılır: "yarrak" → "yarak" gibi; o yüzden burada tek harfli yazılır)
const ANYWHERE = ['siktir', 'sikti', 'sikeyim', 'sikerim', 'sikiyim', 'sikim', 'siken', 'sikik', 'sikis', 'sikip', 'sikmek', 'sikecek', 'sikiyo', 'sikilmis', 'sikicem', 'sikerler', 'orospu', 'orosbu', 'oruspu', 'dalyarak', 'aminakoy', 'aminak', 'pezevenk', 'amcik', 'amk',
  // İngilizce (tekrar eden harfler tek yazılır: "pussy" → "pusy")
  'pusy', 'fuck', 'bitch', 'ashole', 'cunt', 'dildo', 'porno'];
// Gizli küfür: araya boşluk, nokta, rastgele işaret konsa da yakalanır ("s i k t i r", "o.r.o.s.p.u", "xxsiktirxx").
// Sadece uzun ve başka kelimelerle karışmayan kökler (kelimeler arasına yayılabildiği için).
const HIDDEN = ['siktir', 'sikeyim', 'sikerim', 'sikiyim', 'orospu', 'orosbu', 'oruspu', 'pezevenk', 'aminakoy', 'dalyarak', 'gotveren', 'serefsiz', 'gerizekal'];
// Küfür köküyle başlayıp aslında normal olan kelimeler
// (Türkçe karakter kullanmadan yazılan "sikayet", "sikinti", "sikildim" gibi)
const SAFE = ['sikayet', 'sikke', 'sikinti', 'sikici', 'sikil', 'aminoasit', 'gotik', 'gotham', 'shitake', 'ibnisina', 'ibnesina'];

const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', '@': 'a', $: 's', '€': 'e', q: 'k' };
const FOLD = { ş: 's', ç: 'c', ğ: 'g', ö: 'o', ü: 'u', â: 'a', î: 'i', û: 'u' }; // ı ayrı kalır: "sık" ≠ "sik"

function norm(word) {
  let w = word.toLocaleLowerCase('tr');
  w = [...w].map((c) => FOLD[c] ?? LEET[c] ?? c).join('');
  return w.replace(/(.)\1+/g, '$1'); // "siiiik" → "sik"
}

// Rastgele harflerin içine saklanan kısa küfürler ("aaaaasikaaaa", "xxyarakxx"):
// kelime "anlamsız dolgu" gibiyse (aynı harf 3+ kez arka arkaya ya da çok uzun) bu kökler kelimenin her yerinde aranır
const JUNK_ROOTS = ['sik', 'yarak', 'amk', 'amcik', 'amın', 'amina', 'orospu', 'pic', 'ibne', 'pust', 'got', 'gavat', 'kahpe', 'pezeven', 'fuck'];
const looksJunk = (raw) => /(.)\1\1/u.test(raw) || [...raw].length >= 15;

// Admin panelinden eklenen yasaklı kelimeler (sadeleşmiş halleri)
let custom = [];
function setCustom(words) {
  custom = [...new Set((words || []).map((x) => norm(String(x).replace(/[^\p{L}\p{N}@$€]/gu, ''))).filter((x) => x.length >= 2))];
}

function isBad(word) {
  const raw = word.toLocaleLowerCase('tr');
  if (EXACT.has(raw)) return true;
  const w = norm(word);
  if (!w) return false;
  if (EXACT.has(w)) return true;
  // Kısa (1-3 harf) kelimeler sadece tek başına yazılınca ("mal" ≠ "kemal"), uzunlar kelimenin her yerinde
  if (custom.some((r) => (r.length <= 3 ? w === r : w.includes(r)))) return true;
  if (ANYWHERE.some((r) => w.includes(r))) return true;
  if (looksJunk(raw) && JUNK_ROOTS.some((r) => w.includes(r))) return true;
  if (SAFE.some((s) => w.startsWith(s))) return false;
  return PREFIX.some((p) => w.startsWith(p));
}

// Kelimeler: harf, rakam ve @ $ € (leet yazımları için)
const WORD = /[\p{L}\p{N}@$€]+/gu;

// Küfürleri aynı uzunlukta yıldızla değiştir
// Harfleri nokta/boşlukla ayrılmış kısaltmalar: "o.ç", "a.m.k", "a q"
const SPLIT = /(?<![\p{L}\p{N}])(o[\s.\-_*]+[çc]|a[\s.\-_*]+m[\s.\-_*]+k|a[\s.\-_*]+q|s[\s.\-_*]+g)(?![\p{L}\p{N}])/giu;

// Gizli küfürleri bul: harf dışındaki her şeyi atla, harfleri sadeleştir, kökleri ara.
// Bulunan her yerin orijinal metindeki başlangıç-bitiş konumunu döndürür.
const IS_CHAR = /[\p{L}\p{N}@$€]/u;
function hiddenSpans(chars) {
  const seq = []; // { c: sadeleşmiş harf, start, end: orijinaldeki konum }
  chars.forEach((ch, i) => {
    if (!IS_CHAR.test(ch)) return;
    const l = ch.toLocaleLowerCase('tr');
    const c = FOLD[l] ?? LEET[l] ?? l;
    const last = seq[seq.length - 1];
    if (last && last.c === c) last.end = i; // "siiiik" → tek "i"
    else seq.push({ c, start: i, end: i });
  });
  const str = seq.map((x) => x.c).join('');
  const spans = [];
  // Panelden eklenen 4+ harfli kelimeler de araya boşluk konsa bile yakalansın
  for (const root of [...HIDDEN, ...custom.filter((x) => x.length >= 4)]) {
    for (let k = str.indexOf(root); k !== -1; k = str.indexOf(root, k + 1)) spans.push([seq[k].start, seq[k + root.length - 1].end]);
  }
  return spans;
}

function censor(text) {
  if (!text) return text;
  const out = String(text)
    .replace(SPLIT, (m) => '*'.repeat([...m].length))
    .replace(WORD, (w) => (isBad(w) ? '*'.repeat([...w].length) : w));
  // Son olarak gizlenmiş küfürler (araya boşluk/işaret konmuş ya da rastgele harflerin içine saklanmış)
  const chars = [...out];
  const spans = hiddenSpans(chars);
  if (!spans.length) return out;
  for (const [a, b] of spans) for (let i = a; i <= b; i++) if (chars[i] !== ' ') chars[i] = '*';
  return chars.join('');
}

// İçinde küfür var mı (isimler için)
function hasProfanity(text) {
  const s = String(text || '');
  if ((s.match(WORD) || []).some(isBad) || new RegExp(SPLIT.source, 'iu').test(s)) return true;
  return hiddenSpans([...s]).length > 0;
}

module.exports = { censor, hasProfanity, isBad, setCustom };
