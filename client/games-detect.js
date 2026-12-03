// "Şu an ne oynuyor": bilgisayarda açık olan programlar arasında bilinen oyunları arar.
// Sadece oyunun adı arayüze gönderilir; program listesinin kendisi hiçbir yere gönderilmez.
const { execFile } = require('child_process');
const path = require('path');

// program adı (küçük harf) -> oyun adı
const GAMES = {
  'valorant-win64-shipping.exe': 'Valorant',
  'cs2.exe': 'Counter-Strike 2',
  'csgo.exe': 'CS:GO',
  'league of legends.exe': 'League of Legends',
  'leagueoflegends.exe': 'League of Legends',
  'fortniteclient-win64-shipping.exe': 'Fortnite',
  'gta5.exe': 'GTA V',
  'gta5_enhanced.exe': 'GTA V',
  'playgtav.exe': 'GTA V',
  'robloxplayerbeta.exe': 'Roblox',
  'minecraft.windows.exe': 'Minecraft',
  'r5apex.exe': 'Apex Legends',
  'r5apex_dx12.exe': 'Apex Legends',
  'dota2.exe': 'Dota 2',
  'rocketleague.exe': 'Rocket League',
  'eldenring.exe': 'Elden Ring',
  'overwatch.exe': 'Overwatch 2',
  'tslgame.exe': 'PUBG',
  'rainbowsix.exe': 'Rainbow Six Siege',
  'rainbowsix_vulkan.exe': 'Rainbow Six Siege',
  'destiny2.exe': 'Destiny 2',
  'among us.exe': 'Among Us',
  'rustclient.exe': 'Rust',
  'terraria.exe': 'Terraria',
  'stardew valley.exe': 'Stardew Valley',
  'witcher3.exe': 'The Witcher 3',
  'cyberpunk2077.exe': 'Cyberpunk 2077',
  'rdr2.exe': 'Red Dead Redemption 2',
  'marvel-win64-shipping.exe': 'Marvel Rivals',
  'project8.exe': 'Deadlock',
  'metin2client.exe': 'Metin2',
  'knightonline.exe': 'Knight Online',
  'zula.exe': 'Zula',
  'fc25.exe': 'EA FC 25',
  'fc26.exe': 'EA FC 26',
  'cod.exe': 'Call of Duty',
  'cod24-cod.exe': 'Call of Duty',
  'modernwarfare.exe': 'Call of Duty',
  'helldivers2.exe': 'Helldivers 2',
  'palworld-win64-shipping.exe': 'Palworld',
  'lethal company.exe': 'Lethal Company',
  'phasmophobia.exe': 'Phasmophobia',
  'deadbydaylight-win64-shipping.exe': 'Dead by Daylight',
  'fallguys_client_game.exe': 'Fall Guys',
  'thefinals.exe': 'The Finals',
  'battlefield6.exe': 'Battlefield 6',
  'bf2042.exe': 'Battlefield 2042',
  'eurotrucks2.exe': 'Euro Truck Simulator 2',
  'farmingsimulator25.exe': 'Farming Simulator 25',
  'hearthstone.exe': 'Hearthstone',
  'wow.exe': 'World of Warcraft',
  'diablo iv.exe': 'Diablo IV',
  'pathofexile.exe': 'Path of Exile',
  'pathofexile2.exe': 'Path of Exile 2',
  'warframe.x64.exe': 'Warframe',
  'brawlhalla.exe': 'Brawlhalla',
  'geometrydash.exe': 'Geometry Dash',
  'osu!.exe': 'osu!',
  'hollow_knight.exe': 'Hollow Knight',
  'repo.exe': 'R.E.P.O.',
  'peak.exe': 'PEAK',
  'schedule i.exe': 'Schedule I',
  'cs2': 'Counter-Strike 2', // Linux
  'dota2': 'Dota 2',
  'factorio': 'Factorio',
  'factorio.exe': 'Factorio',
};

function listProcesses() {
  return new Promise((resolve) => {
    if (process.platform === 'win32') {
      execFile('tasklist', ['/fo', 'csv', '/nh'], { windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (err, out) => {
        if (err) return resolve([]);
        resolve(out.split(/\r?\n/).map((l) => (l.match(/^"([^"]+)"/) || [])[1]).filter(Boolean));
      });
    } else {
      // Linux: Proton/Wine ile çalışan Windows oyunları da komut satırında .exe adıyla görünür
      execFile('ps', ['-A', '-o', 'args='], { maxBuffer: 8 * 1024 * 1024 }, (err, out) => {
        if (err) return resolve([]);
        const names = [];
        for (const line of out.split('\n')) {
          const exe = line.match(/([^\\/]+\.exe)\b/i);
          if (exe) names.push(exe[1]);
          const first = line.trim().split(/\s+/)[0];
          if (first) names.push(path.basename(first));
        }
        resolve(names);
      });
    }
  });
}

async function detectGame() {
  const names = await listProcesses();
  for (const n of names) {
    const g = GAMES[n.toLowerCase()];
    if (g) return g;
  }
  return null;
}

// Her 15 saniyede bir bak; değişince bildir
function watchGames(onChange) {
  let last;
  const check = async () => {
    const g = await detectGame().catch(() => null);
    if (g !== last) {
      last = g;
      onChange(g);
    }
  };
  check();
  const timer = setInterval(check, 15000);
  return { refresh: () => { last = undefined; check(); }, stop: () => clearInterval(timer) };
}

module.exports = { watchGames, detectGame, GAMES };
