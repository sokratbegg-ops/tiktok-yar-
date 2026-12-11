// Kick sohbet bağlantısı (tarayıcıdan, giriş gerekmez)
// Kick sohbeti Pusher üzerinden yayınlanıyor; kanal adından sohbet odası numarası bulunup ona abone olunur.
window.KickChat = (() => {
  const PUSHER = 'wss://ws-us2.pusher.com/app/32cbd69e4b950bf97679?protocol=7&client=js&version=8.4.0-rc2&flash=false';
  let ws = null, stopped = false, retry = null, seen = new Set();
  const log = (msg) => { try { fetch('kicklog?m=' + encodeURIComponent(String(msg).slice(0, 400))); } catch {} };

  async function findRoom(slug) {
    const manual = /^\d+$/.test(slug) ? slug : null;        // doğrudan oda numarası yazıldıysa
    if (manual) return { chatroom: manual, channel: null };
    const r = await fetch('kick/chatroom?slug=' + encodeURIComponent(slug));
    if (!r.ok) throw new Error((await r.text()) || 'kanal bulunamadı');
    return r.json();
  }

  function connect(slug, h) {
    stopped = false;
    h.status('Kick kanalı aranıyor…');
    findRoom(slug).then(room => {
      h.status('Kick sohbetine bağlanıyor…');
      open(room, h);
    }).catch(err => {
      h.status('Kick kanalı bulunamadı: ' + err.message, 'bad'); log('oda bulunamadı ' + slug + ': ' + err.message);
      if (!stopped) retry = setTimeout(() => connect(slug, h), 30000);
    });
  }

  function open(room, h) {
    ws = new WebSocket(PUSHER);
    ws.onmessage = ev => {
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (m.event === 'pusher:connection_established') {
        ws.send(JSON.stringify({ event: 'pusher:subscribe', data: { auth: '', channel: `chatrooms.${room.chatroom}.v2` } }));
        ws.send(JSON.stringify({ event: 'pusher:subscribe', data: { auth: '', channel: `chatroom_${room.chatroom}` } }));
        if (room.channel) ws.send(JSON.stringify({ event: 'pusher:subscribe', data: { auth: '', channel: `channel.${room.channel}` } }));
        if (room.channel) ws.send(JSON.stringify({ event: 'pusher:subscribe', data: { auth: '', channel: `channel_${room.channel}` } }));
        h.status('● Kick sohbetine bağlı', 'ok');
        return;
      }
      if (m.event === 'pusher:ping') { ws.send(JSON.stringify({ event: 'pusher:pong', data: {} })); return; }
      if (String(m.event).startsWith('pusher')) return;
      let d = m.data; try { if (typeof d === 'string') d = JSON.parse(d); } catch {}
      if (/ChatMessage/i.test(m.event) && d && d.content != null) {
        if (seen.has(d.id)) return; seen.add(d.id); if (seen.size > 500) seen = new Set([...seen].slice(-200));
        const s = d.sender || {};
        const text = String(d.content).replace(/\[emote:\d+:([^\]]*)\]/g, '$1');   // emote kodlarını sadeleştir
        h.comment({ yorum: text, kullanici: s.username || s.slug || 'kick', uid: 'kick:' + (s.id || s.slug || s.username) });
        return;
      }
      // Kicks hediyesi ve diğer olaylar: 2. adım için kaydet
      if (!seen.has('ev:' + m.event)) { seen.add('ev:' + m.event); log('olay ' + m.event + ' ' + JSON.stringify(d).slice(0, 300)); }
      const gift = d && (d.gift || d.kicks || (/kick|gift/i.test(m.event) ? d : null));
      if (gift && /kick/i.test(m.event) && h.gift) {
        const s = d.sender || d.user || {};
        h.gift({ hediye: gift.name || gift.gift_name || 'Kicks', giftId: gift.gift_id || gift.id || 0, coin: +(gift.amount || gift.kicks || d.amount || 1),
                 adet: 1, kullanici: s.username || 'kick', uid: 'kick:' + (s.id || s.username) });
      }
    };
    ws.onclose = () => { h.status('Kick bağlantısı koptu, tekrar deneniyor…', 'bad'); if (!stopped) retry = setTimeout(() => open(room, h), 5000); };
    ws.onerror = () => {};
  }
  function stop() { stopped = true; clearTimeout(retry); try { ws && ws.close(); } catch {} }
  return { connect, stop };
})();
