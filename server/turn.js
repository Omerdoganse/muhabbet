// TURN sunucusu: iki bilgisayar doğrudan bağlanamayınca (telefon hotspot'u, CGNAT, okul/iş ağı)
// sesi/görüntüyü aradan taşıyan aracı sunucu. Sadece giriş yapmış kişilere verilir.
//
// Ayarlar (Render > Environment):
//   Cloudflare (önerilen, ayda 1000 GB ücretsiz):
//     CF_TURN_KEY_ID     = Cloudflare > Realtime > TURN Server'da oluşturulan anahtarın kimliği
//     CF_TURN_API_TOKEN  = aynı anahtarın API token'ı
//   ya da elle (ör. Metered):
//     TURN_URLS          = virgülle ayrılmış adresler (turn:a.com:3478,turns:a.com:443?transport=tcp)
//     TURN_USERNAME, TURN_CREDENTIAL
// Hiçbiri yoksa boş liste döner, uygulama sadece doğrudan bağlantı dener (eskisi gibi).

const TTL = 24 * 3600; // Cloudflare'den alınan giriş bilgisi 24 saat geçerli
let cache = null; // { servers, until }
let pending = null;

// Tarayıcılar 53. portu engeller (Cloudflare de bunu önerir): o adresleri at
const dropPort53 = (urls) => [].concat(urls || []).filter((u) => !/:53(\?|$)/.test(u));

async function fromCloudflare() {
  const id = process.env.CF_TURN_KEY_ID;
  const token = process.env.CF_TURN_API_TOKEN;
  if (!id || !token) return null;
  const res = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(id)}/credentials/generate-ice-servers`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ttl: TTL }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Cloudflare TURN ${res.status}`);
  const j = await res.json();
  // Yeni API dizi, eskisi tek nesne döndürüyor: ikisini de kabul et
  return [].concat(j.iceServers || [])
    .map((s) => ({ ...s, urls: dropPort53(s.urls) }))
    .filter((s) => s.urls.length);
}

function fromEnv() {
  const urls = String(process.env.TURN_URLS || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (!urls.length) return null;
  return [{ urls, username: process.env.TURN_USERNAME || '', credential: process.env.TURN_CREDENTIAL || '' }];
}

const configured = () => !!((process.env.CF_TURN_KEY_ID && process.env.CF_TURN_API_TOKEN) || process.env.TURN_URLS);

async function iceServers() {
  if (!configured()) return [];
  if (cache && cache.until > Date.now()) return cache.servers;
  pending ||= (async () => {
    try {
      const servers = (await fromCloudflare()) || fromEnv() || [];
      // Süresi dolmadan 1 saat önce yenile
      cache = { servers, until: Date.now() + (TTL - 3600) * 1000 };
      return servers;
    } catch (err) {
      console.warn('TURN bilgisi alınamadı:', err.message);
      // Hata olursa elle girilen ayar varsa onu, yoksa eski bilgiyi kullan; 1 dk sonra tekrar dene
      const servers = fromEnv() || cache?.servers || [];
      cache = { servers, until: Date.now() + 60 * 1000 };
      return servers;
    } finally {
      pending = null;
    }
  })();
  return pending;
}

module.exports = { iceServers, configured };
