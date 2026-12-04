# 💬 Muhabbet

Arkadaşlarınla oyun oynarken konuşmak için Discord benzeri masaüstü uygulaması.
Sesli ve yazılı sohbet, ekran paylaşımı, mini oyunlar, oyun parasıyla kumarhane ve 8 farklı tema bir arada.

![Ana ekran](docs/ekran/ana.png)

## Özellikler

### 🔊 Sesli ve görüntülü sohbet
- Sesli kanallar (Genel Ses, Oyun Odası 1-2, AFK) ve **＋** ile açılan geçici odalar. Ses doğrudan kişiler arasında akar (WebRTC P2P).
- Konuşanın avatarının çevresinde sesin şiddetine göre büyüyen ışıklı halka.
- 📷 Kamera ile görüntülü konuşma (video ızgarası).
- 🖥️ Ekran paylaşımı: köşe penceresi, ayrı pencere ya da tam ekran.
- 📺 YouTube'u birlikte izleme/dinleme. Herkesin videosu aynı yerde ilerler.
- 🍅 Ortak Pomodoro sayacı.
- 🎬 Son 30 saniyeyi klip olarak kaydetme (`Ctrl+Shift+K`).
- 🔇 Mikrofon kapatma ve 🙉 sağırlaştırma. **Global kısayollar** oyun açıkken bile çalışır: `Ctrl+Shift+M` mikrofon, `Ctrl+Shift+D` sağırlaştırma.
- 🎚️ Her arkadaş için ayrı ses seviyesi (ses kanalında ismin üzerine gel).

### 💬 Yazılı sohbet
- Yazı kanalları (#genel, #oyun, #klipler) ve her ses odasının kendi sohbeti.
- 📩 Özel mesajlar. Konuşmayı kaldırma ve kişiyi engelleme.
- 📎 Fotoğraf ve dosya paylaşımı, tıklanabilir linkler, emoji seçici.
- ↩️ Mesaja cevap verme ve kendi mesajını silme. Mesaj geçmişi kalıcıdır.
- ✍️ "Yazıyor…" göstergesi ve okunmamış mesaj rozetleri.
- 📊 Anket ve 🎡 karar çarkı.
- 🎮 Oynadığın oyun isminin yanında görünür (istersen kapatabilirsin).
- 🧼 Küfür filtresi. Gizlenmiş ve bitişik yazılmış küfürleri de yakalar.

### 🎮 Mini oyunlar
Kanaldaki herkese açılır. Kazanan oyun parası alır.

XOX · Refleks yarışı · Bilgi yarışması · Kelime zinciri · Çiz-tahmin et · Para düellosu

![Mini oyunlar](docs/ekran/oyunlar.png)

### 🎰 Kumarhane (oyun parası, gerçek para yok)
- Blackjack, rulet, slot, zar, yazı-tura, düello ve sıralama.
- 👥 **Ortak Blackjack masası:** 5 kişiye kadar aynı kasaya karşı oynanır. Oturmayanlar canlı izler. Sırayla oynanır, bahis ve hamle için süre vardır.
- Günlük bonus ve canlı güncellenen #para-tablosu kanalı.

| Ortak masa | Slot |
|---|---|
| ![Ortak Blackjack masası](docs/ekran/masa.png) | ![Kumarhane](docs/ekran/kumarhane.png) |

### 🎨 Görünüm
- 8 tema: Eğlenceli, Ciddi, Karanlık, Aydınlık, **Cam** (varsayılan), Keskin Gece, Keskin Beyaz ve Terminal.
- Cam temasında saydamlık ayarı.
- Animasyonlar: mesaj gelişi, emoji yağmuru, ses odasına giriş/çıkış, pencere açılışı ve kanallar arasında kayan ışıklı seçim. Bilgisayar zorlanırsa Ayarlar'dan tek tıkla kapatılabilir.

| Eğlenceli | Karanlık | Terminal |
|---|---|---|
| ![Eğlenceli tema](docs/ekran/tema-fun.png) | ![Karanlık tema](docs/ekran/tema-dark.png) | ![Terminal tema](docs/ekran/tema-terminal.png) |

| Giriş ekranı | Ayarlar |
|---|---|
| ![Giriş ekranı](docs/ekran/giris.png) | ![Ayarlar](docs/ekran/ayarlar.png) |

### ⚙️ Ayarlar
- Mikrofon, kamera ve hoparlör seçimi.
- Ses giriş ve çıkış seviyesi, mikrofon göstergesi.
- Gürültü engelleme ve yankı iptali.
- Kanala giren ve çıkan için bildirim sesi.

### 👑 Admin paneli
- Şifreyle girilir.
- Aktif kişileri, günlük kullanımı (çevrimiçi ve seste geçen süre, mesaj sayısı, oynanan oyunlar), girişleri, IP'leri ve cihazları gösterir.
- Para verme/alma, atma, yasaklama, duyuru yapma ve mesaj silme.
- Yasaklı kelimeleri yönetme.

### 💻 Platformlar
- Windows (taşınabilir `.exe`) ve Linux (AppImage, Wayland'da ekran paylaşımı dahil).
- Uygulaması olmayan arkadaşın tarayıcıdan da katılabilir. Sunucu adresini açması yeterli.

## Yapı
```
server/   Node.js sunucu (Express + Socket.IO): sohbet, sinyal iletimi, oyunlar, kumarhane, admin.
          Web arayüzünü de sunar.
client/   Electron masaüstü uygulaması (arayüz: client/app)
docs/     README ekran görüntüleri
```
Arayüz sunucudan yüklenir. Bu yüzden arayüzdeki değişiklikler için sunucuyu güncellemek yeterli, yeni `.exe` gerekmez.

## Çalıştırma

**1) Sunucuyu başlat** (grupta yalnızca BİR kişi yapar):
```powershell
cd server; npm install; npm start
```

**2) Uygulamayı aç** (herkes):
```powershell
cd client; npm install; npm start
```
Giriş ekranına kullanıcı adını ve sunucu adresini yaz.

Sunucu adresinin hazır gelmesini istersen:
1. `client/app/config.example.js` dosyasını `config.js` adıyla kopyala.
2. `defaultServer` kısmına sunucu adresini yaz.

`config.js` GitHub'a yüklenmez.

**3) Kurulum dosyası oluştur** (arkadaşlara göndermek için, Node gerekmez):
```powershell
cd client; npm run dist
```
Windows için `client/dist` içindeki `.exe`'yi gönder. Linux için `npm run dist:linux` ile AppImage oluşturulur. Linux sürümü GitHub Actions ile de otomatik derlenir.

## Sunucuyu internete açma
Sunucu varsayılan olarak `3000` portunda çalışır. Dışarıdan erişim için şunlardan biri yeterli:

1. **Ücretsiz bulut (önerilen):** Repo, Render için hazır bir `render.yaml` içerir. Render'da New → Blueprint ile kurulur.
2. **Aynı ağdaysanız (LAN):** adres `http://<senin-yerel-IP'n>:3000` olur.
3. **Tünel:** `cloudflared tunnel --url http://localhost:3000` komutunun verdiği `https://....trycloudflare.com` adresini paylaş.
4. **Port yönlendirme:** modemde 3000 portunu bilgisayarına yönlendir. Adres `http://<dış-IP'n>:3000` olur.

### Sunucu ortam değişkenleri (isteğe bağlı)

| Değişken | Ne işe yarar |
|---|---|
| `ADMIN_PASSWORD` | Admin paneli şifresi |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Mesaj geçmişi, para ve istatistikler sunucu yeniden başlasa da kaybolmaz |
| `DATA_DIR` | Upstash yoksa verilerin kaydedileceği klasör |
| `CF_TURN_KEY_ID`, `CF_TURN_API_TOKEN` | Cloudflare TURN anahtarı: telefon hotspot'u / CGNAT yüzünden doğrudan bağlanamayanların sesi bu aracı sunucudan geçer |
| `TURN_URLS`, `TURN_USERNAME`, `TURN_CREDENTIAL` | Cloudflare yerine başka bir TURN sunucusu (ör. Metered) |

> Not: Ses P2P olduğu için telefon hotspot'u, CGNAT veya kurumsal ağlarda bazı kişiler doğrudan bağlanamaz.
> Yukarıdaki TURN ayarları girilirse bu kişilerin sesi aracı sunucudan geçer (`server/turn.js`).
