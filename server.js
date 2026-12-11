// TikTok canlı yayın yarış oyunu - sunucu
// Görevi: TikTok yayınına bağlanıp hediye ve yorumları oyun sayfasına anlık iletmek.
import http from 'node:http';
import zlib from 'node:zlib';
const libCache = {};
const kickRooms = {};
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TikTokLiveConnection, WebcastEvent, ControlEvent } from 'tiktok-live-connector';

const dir = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;
const SIGN_KEY = process.env.EULER_API_KEY || undefined; // isteğe bağlı

// TikTok alan adları değişebiliyor: kullanıcıyı her olası alandan oku
function who(u) {
  u = u || {};
  const img = x => x?.url?.[0] || x?.urlList?.[0] || x?.urls?.[0] || '';
  return {
    kullanici: u.nickname || u.nickName || u.uniqueId || u.displayId || '',
    uid: u.uniqueId || u.displayId || u.secUid || (u.id != null && String(u.id) !== '0' ? String(u.id) : '') || (u.userId ? String(u.userId) : '') || u.nickname || '',
    foto: img(u.profilePicture) || img(u.avatarThumb) || img(u.avatarMedium) || img(u.avatarLarge) || '',
  };
}

// kullanıcı adı -> { conn, clients:Set, streaks:Map, durum }
const rooms = new Map();

function send(room, type, data) {
  const line = `data: ${JSON.stringify({ type, ...data })}\n\n`;
  for (const res of room.clients) res.write(line);
}

function getRoom(user) {
  if (rooms.has(user)) return rooms.get(user);
  const room = { clients: new Set(), streaks: new Map(), durum: 'baglaniyor', conn: null, retry: null };
  rooms.set(user, room);
  connect(user, room);
  return room;
}

function connect(user, room) {
  clearTimeout(room.retry);
  const conn = new TikTokLiveConnection(user, { apiKey: SIGN_KEY, processInitialData: false, enableExtendedGiftInfo: true }); // hediye adları ve resimleri gelsin
  room.conn = conn;
  room.durum = 'baglaniyor';
  send(room, 'durum', { durum: 'baglaniyor' });

  conn.connect().then(() => {
    room.durum = 'bagli'; room.fails = 0;
    send(room, 'durum', { durum: 'bagli' });
    console.log(`[${user}] bağlandı`);
    conn.fetchAvailableGifts().then(r => {
      const list = Array.isArray(r) ? r : (r?.gifts || r?.data?.gifts || []);
      room.gifts = {};
      room.giftNames = {};
      for (const x of list) {
        if (x?.id && x?.name) room.giftNames[x.id] = x.name;
        const img = x?.image?.url_list?.[0] || x?.icon?.url_list?.[0] || x?.image?.url?.[0];
        if (x?.name && img) room.gifts[String(x.name).toLowerCase()] = img;
      }
      send(room, 'hediyeler', { liste: room.gifts });
    }).catch(() => {});
  }).catch(err => {
    const msg = String(err?.message || err);
    room.fails = (room.fails || 0) + 1;
    let wait = Math.min(15000 * 2 ** (room.fails - 1), 5 * 60000);     // 15 sn, 30 sn, 1 dk, 2 dk ... en fazla 5 dk
    let durum = 'hata';
    if (/rate.?limit/i.test(msg)) { durum = 'limit'; wait = 10 * 60000; } // limit dolduysa 10 dk bekle
    else if (/online/i.test(msg)) { durum = 'hata'; wait = Math.max(wait, 30000); }
    room.durum = durum;
    room.nextTry = Date.now() + wait;
    send(room, 'durum', { durum, mesaj: msg, bekle: Math.round(wait / 1000) });
    console.log(`[${user}] bağlanamadı (${Math.round(wait / 1000)} sn sonra tekrar): ${msg.split('\n')[0]}`);
    scheduleRetry(user, room, wait);
  });

  conn.on(WebcastEvent.GIFT, d => {
    const g = d.giftDetails || d.gift || {};
    const knownIds = { 5655: 'Rose', 5269: 'TikTok', 6064: 'GG', 7934: 'Heart Me' };
    const giftName = g.giftName || g.name || d.giftName || d.extendedGiftInfo?.name || room.giftNames?.[d.giftId] || knownIds[d.giftId] || String(d.giftId);
    const coin = g.diamondCount || g.diamond_count || g.diamondCnt || d.extendedGiftInfo?.diamond_count || 1;
    const count = d.repeatCount || d.comboCount || d.groupCount || 1;
    // Seri (combo) hediyelerde sadece yeni gelen kısmı say, böylece hayvan anında ilerler
    const key = `${d.user?.userId}-${d.giftId}-${d.groupId}`;
    const before = room.streaks.get(key) || 0;
    const delta = Math.max(0, count - before);
    if (g.giftType === 1 && !d.repeatEnd) room.streaks.set(key, count);
    else room.streaks.delete(key);
    if (delta > 0) {
      room.stats = room.stats || { begeni: 0, yorum: 0, hediye: 0 }; room.stats.hediye += delta;
      console.log(`[${user}] hediye: "${giftName}" (id ${d.giftId}, ${coin} coin) x${delta}`);
      send(room, 'hediye', {
        hediye: giftName, giftId: d.giftId, adet: delta, coin,
        resim: g.giftImage?.url?.[0] || g.icon?.url?.[0] || d.extendedGiftInfo?.image?.url_list?.[0] || '',
        ...who(d.user),
      });
    }
  });

  // Tanı: ilk birkaç yorum/beğeni mesajının ham hâlini kaydet
  conn.on(ControlEvent.DECODED_DATA, (method, decoded, payload) => {
    const kind = /Like/.test(method) ? 'like' : /Gift/.test(method) ? 'gift' : null;
    room.dumps = room.dumps || {}; if (!kind || (room.dumps[kind] = (room.dumps[kind] || 0) + 1) > 2) return;
    const nonEmpty = {};
    for (const [k, v] of Object.entries(decoded?.data || {})) {
      if (v === '' || v === 0 || v == null || (Array.isArray(v) && !v.length)) continue;
      nonEmpty[k] = typeof v === 'object' ? Object.keys(v).slice(0, 12) : v;
    }
    console.log(`[${user}] HAM ${method}: alanlar=${JSON.stringify(nonEmpty).slice(0, 600)}`);
    try { console.log(`[${user}] HAM64 ${method}: ${Buffer.from(payload).toString('base64').slice(0, 1500)}`); } catch {}
  });

  // Tanı: TikTok'tan gelen ham mesaj türlerini say
  conn.on(ControlEvent.RAW_DATA, (type) => {
    room.types = room.types || {};
    const k = String(type || '?').replace(/^Webcast/, '').replace(/Message$/, '');
    room.types[k] = (room.types[k] || 0) + 1;
  });

  conn.on(WebcastEvent.LIKE, d => {
    const adet = d.likeCount || d.count || 1; // beğeni mesajı geldiyse en az 1
    room.stats = room.stats || { begeni: 0, yorum: 0, hediye: 0 }; room.stats.begeni += adet;
    if (adet > 0) send(room, 'begeni', { adet, ...who(d.user) });
  });

  conn.on(WebcastEvent.CHAT, d => {
    room.stats = room.stats || { begeni: 0, yorum: 0, hediye: 0 }; room.stats.yorum++;
    const yazi = d.content ?? d.comment ?? d.text ?? '';
    console.log(`[${user}] yorum (${room.clients.size} sayfa açık): ${who(d.user).kullanici || '?'}: ${JSON.stringify(String(yazi).slice(0, 60))}`);
    send(room, 'yorum', { yorum: String(yazi), ...who(d.user) });
  });

  conn.on(WebcastEvent.STREAM_END, () => {
    room.durum = 'bitti';
    send(room, 'durum', { durum: 'bitti' });
    scheduleRetry(user, room, 60000);
  });
  conn.on(ControlEvent.DISCONNECTED, () => {
    if (room.durum === 'bagli') { room.durum = 'koptu'; send(room, 'durum', { durum: 'koptu' }); scheduleRetry(user, room, 10000); }
  });
  conn.on(ControlEvent.ERROR, () => {});
}

// Dakikada bir özet kaydı: yayından ne geldiğini görmek için
setInterval(() => {
  for (const [user, room] of rooms) {
    const st = room.stats;
    if (st && (st.begeni || st.yorum || st.hediye)) console.log(`[${user}] son 1 dk: ${st.begeni} beğeni, ${st.yorum} yorum, ${st.hediye} hediye`);
    if (room.types && Object.keys(room.types).length) console.log(`[${user}] TikTok mesaj türleri (1 dk): ` + Object.entries(room.types).map(([k, v]) => `${k}=${v}`).join(', '));
    room.stats = { begeni: 0, yorum: 0, hediye: 0 }; room.types = {};
  }
}, 60000);

function scheduleRetry(user, room, wait = 15000) {
  if (room.retry && room.retryAt && room.retryAt > Date.now()) return; // zaten bekleyen bir deneme var
  clearTimeout(room.retry);
  room.retryAt = Date.now() + wait;
  room.retry = setTimeout(() => {
    room.retry = null; room.retryAt = 0;
    if (room.clients.size === 0) { try { room.conn?.disconnect(); } catch {} rooms.delete(user); return; }
    try { room.conn?.disconnect(); } catch {}
    connect(user, room);
  }, wait);
}

const files = { '/': 'index.html', '/index.html': 'index.html', '/config.js': 'config.js', '/taht': 'taht.html', '/taht.html': 'taht.html', '/krallik': 'krallik.html', '/krallik.html': 'krallik.html', '/halay': 'halay.html', '/halay.html': 'halay.html', '/kick.js': 'kick.js' };
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');

  if (url.pathname === '/events') {
    const user = (url.searchParams.get('user') || '').replace(/^@/, '').trim().toLowerCase();
    if (!user) { res.writeHead(400); return res.end('kullanici gerekli'); }
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    const room = getRoom(user);
    room.clients.add(res);
    res.write(`data: ${JSON.stringify({ type: 'durum', durum: room.durum })}\n\n`);
    if (room.gifts) res.write(`data: ${JSON.stringify({ type: 'hediyeler', liste: room.gifts })}\n\n`);
    if (['hata', 'bitti', 'koptu', 'limit'].includes(room.durum)) scheduleRetry(user, room, Math.max(0, (room.nextTry || 0) - Date.now()) || 15000);
    const ping = setInterval(() => res.write(': ping\n\n'), 20000);
    req.on('close', () => { clearInterval(ping); room.clients.delete(res); });
    return;
  }

  // 3D kütüphanesi (three.js) — sıkıştırılmış ve önbellekli
  if (url.pathname === '/lib/three.module.js' || url.pathname === '/lib/three.core.js') {
    const name = url.pathname.slice(5);
    if (!libCache[name]) libCache[name] = zlib.gzipSync(fs.readFileSync(path.join(dir, 'node_modules/three/build', name)));
    res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Content-Encoding': 'gzip', 'Cache-Control': 'public, max-age=86400' });
    return res.end(libCache[name]);
  }
  // Kick: kanal adından sohbet odası numarasını bul
  if (url.pathname === '/kick/chatroom') {
    const slug = (url.searchParams.get('slug') || '').replace(/^@/, '').trim().toLowerCase();
    if (!/^[a-z0-9_-]{2,40}$/.test(slug)) { res.writeHead(400); return res.end('geçersiz kanal adı'); }
    if (kickRooms[slug]) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(kickRooms[slug])); }
    fetch('https://kick.com/api/v2/channels/' + slug, { headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', 'Accept': 'application/json' }, signal: AbortSignal.timeout(10000) })
      .then(async r => {
        const txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch {}
        if (!r.ok || !j?.chatroom?.id) { console.log(`[kick:${slug}] oda bulunamadı: HTTP ${r.status} ${txt.slice(0, 120).replace(/\s+/g, ' ')}`); res.writeHead(502); return res.end(r.status === 404 ? 'kanal yok' : 'Kick cevap vermedi (' + r.status + ')'); }
        kickRooms[slug] = { chatroom: j.chatroom.id, channel: j.id };
        console.log(`[kick:${slug}] sohbet odası ${j.chatroom.id}, kanal ${j.id}`);
        res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(kickRooms[slug]));
      }).catch(e => { console.log(`[kick:${slug}] hata: ${e.message}`); res.writeHead(502); res.end('Kick\'e ulaşılamadı'); });
    return;
  }
  // Kick: tarayıcıdan gelen tanı kayıtları (2. adım: Kicks hediyeleri)
  if (url.pathname === '/kicklog') { console.log('[kick] ' + String(url.searchParams.get('m') || '').slice(0, 400)); res.writeHead(204); return res.end(); }

  // TikTok profil fotoğrafı aktarıcısı (3D yüz dokusu için; sadece TikTok resim sunucuları)
  if (url.pathname === '/img') {
    let u; try { u = new URL(url.searchParams.get('u') || ''); } catch { res.writeHead(400); return res.end(); }
    if (u.protocol !== 'https:' || !/(^|\.)(tiktokcdn(-us|-eu)?\.com|ibyteimg\.com|byteimg\.com|muscdn\.com)$/.test(u.hostname)) { res.writeHead(403); return res.end(); }
    fetch(u, { signal: AbortSignal.timeout(8000) }).then(async r => {
      if (!r.ok) { res.writeHead(502); return res.end(); }
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > 2e6) { res.writeHead(413); return res.end(); }
      res.writeHead(200, { 'Content-Type': r.headers.get('content-type') || 'image/jpeg', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=3600' });
      res.end(buf);
    }).catch(() => { res.writeHead(502); res.end(); });
    return;
  }

  // Müzik dosyaları: projeye eklenen .mp3 / .m4a dosyalarını sunar
  let file = files[url.pathname];
  if (!file && /^\/[\w\-. ]+\.(mp3|m4a|png|jpg|webp)$/i.test(decodeURIComponent(url.pathname))) file = decodeURIComponent(url.pathname).slice(1);
  if (!file) { res.writeHead(404); return res.end('yok'); }
  const full = path.join(dir, file);
  fs.readFile(full, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('yok'); }
    const ext = path.extname(file).toLowerCase();
    const headers = { 'Content-Type': types[ext] || 'application/octet-stream' };
    if (ext === '.html' || ext === '.js') headers['Cache-Control'] = 'no-cache, no-store, must-revalidate'; // hep en yeni sürüm
    res.writeHead(200, headers);
    res.end(buf);
  });
}).listen(PORT, () => console.log(`Oyun hazır: http://localhost:${PORT}`));
