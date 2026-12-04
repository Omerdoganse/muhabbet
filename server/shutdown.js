// Sunucu kapanırken (ör. Render yeni sürüme geçerken) bekleyen kayıtları yaz, sonra çık.
// Her modül kendi "kaydet" işini buraya ekler; hepsi birlikte en fazla 5 sn beklenir.
const hooks = [];
let closing = false;
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => {
    if (closing) return;
    closing = true;
    await Promise.race([
      Promise.allSettled(hooks.map((fn) => fn())),
      new Promise((r) => setTimeout(r, 5000)),
    ]);
    process.exit(0);
  });
}
module.exports = (fn) => hooks.push(fn);
