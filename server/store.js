// Kalıcı kayıt: Upstash Redis ayarlıysa oraya, değilse diske JSON olarak yazar.
// Render'ın ücretsiz sunucusu uyuyup uyanınca diskteki dosyalar silinir; o yüzden canlıda Upstash kullanılır.
// Render ortam değişkenleri: UPSTASH_REDIS_REST_URL ve UPSTASH_REDIS_REST_TOKEN
const fs = require('fs');
const path = require('path');

const URL = process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;
const remote = !!(URL && TOKEN);

async function redis(cmd) {
  const r = await fetch(URL, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmd),
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error('Upstash ' + r.status);
  return (await r.json()).result;
}

module.exports = function createStore(file) {
  const key = 'muhabbet:' + path.basename(file, '.json');
  return {
    remote,
    async load() {
      try {
        const raw = remote ? await redis(['GET', key]) : fs.readFileSync(file, 'utf8');
        return raw ? JSON.parse(raw) : null;
      } catch (e) {
        if (remote) console.log('Kayıt okunamadı:', e.message);
        return null;
      }
    },
    async save(obj) {
      const raw = JSON.stringify(obj);
      try {
        if (remote) return void (await redis(['SET', key, raw]));
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file + '.tmp', raw);
        fs.renameSync(file + '.tmp', file);
      } catch (e) {
        console.log('Kaydedilemedi:', e.message);
      }
    },
  };
};
