// The interface demo's friends (made up), and a listening history for Hopped and the Charts, counted by
// Nabbit's own rules (lib/player/hopped.js and charts.js: window.DemoLib). Used by demo.js.
window.DemoPeople = ({ wait, listen }) => {
  const copy = (x) => JSON.parse(JSON.stringify(x));
  const now = Date.now(), DAY = 864e5, MIN = 6e4;

  // ---------- Friends ----------
  const friend = (id, name, online, lite, full, seen) => ({ id, name, online, since: full.since + 20 * DAY, seen: seen || now, unread: 0, lite: { join: true, req: true, ...lite }, full: { ...lite, ...full } });
  const friends = [
    friend('ada', 'Ada', true, { lv: 24, s: 'playing', t: 'Lighthouse Keeper', a: 'Glass Harbor', al: 'Tidewater', pos: 96, len: 288 }, { since: now - 210 * DAY, stats: { albums: 412, songs: 5230, bytes: 1.62e11, secs: 1.31e6 }, top: [{ n: 'Glass Harbor', plays: 61 }, { n: 'Neon Tide', plays: 38 }, { n: 'Studio B', plays: 22 }], playlists: [{ id: 'a1', name: 'Night bus', count: 48, collab: true }, { id: 'a2', name: 'Slow mornings', count: 31 }] }),
    friend('juno', 'Juno', true, { lv: 11, s: 'paused', t: 'Low Orbit', a: 'Hollow Arcade', al: 'Lantern Season', pos: 201, len: 294 }, { since: now - 65 * DAY, stats: { albums: 96, songs: 1204, bytes: 3.1e10, secs: 2.9e5 }, top: [{ n: 'Hollow Arcade', plays: 44 }, { n: 'Moth Radio', plays: 17 }], playlists: [{ id: 'j1', name: 'Boss fight', count: 27, collab: true }] }),
    friend('theo', 'Theo', false, { lv: 37 }, { since: now - 390 * DAY, stats: { albums: 1190, songs: 14870, bytes: 6.4e11, secs: 4.4e6 }, top: [{ n: 'Studio B', plays: 80 }], playlists: [] }, now - 5 * 36e5),
  ];
  friends[1].unread = 1;
  let n = 0, sheet = ''; // (sheet: your Nabbit, drawn by src/bot-look.js; the friends wear the same)
  const msg = (ago, me, d) => ({ id: `m${++n}`, at: now - ago * MIN, me, st: 'sent', re: {}, ...d });
  const chats = {
    ada: [msg(64, false, { text: 'have you heard the new Glass Harbor?' }), msg(62, true, { text: 'not yet, is it good' }), msg(61, false, { song: { t: 'Lighthouse Keeper', a: 'Glass Harbor', al: 'Tidewater' }, text: 'start here' }), msg(48, true, { emote: '🔥' })],
    juno: [msg(12, false, { text: 'join me later? doing a whole Hollow Arcade run' })], theo: [],
  };
  chats.ada[2].re = { me: '❤️' };
  const view = () => copy({ on: true, me: { code: 'DEMO-NABBIT' }, friends: friends.map((f) => ({ ...f, sheet })), incoming: [], outgoing: [], show: { hidden: [] } });
  const demoOnly = async () => ({ error: 'That works in Nabbit itself, not in the demo.' });

  // ---------- A year of listening ----------
  const SONGS = [['Studio B', 'Night Drive', '03', 'Neon Static', 290, 9], ['Hollow Arcade', 'Paper Planes', '02', 'Static Bloom', 187, 8], ['Glass Harbor', 'Tidewater', '02', 'Lighthouse Keeper', 288, 6], ['Hollow Arcade', 'Lantern Season', '03', 'Low Orbit', 294, 6], ['Studio B', 'Night Drive', '02', 'Overpass', 253, 5],
    ['Glass Harbor', 'Tidewater', '01', 'Low Tide', 251, 4], ['Hollow Arcade', 'Paper Planes', '03', 'Afterglow', 224, 4], ['Glass Harbor', 'Tidewater', '06', 'High Tide', 286, 3], ['Hollow Arcade', 'Lantern Season', '07', 'Driftwood', 292, 3], ['Studio B', 'Night Drive', '05', 'Outro (Morning)', 214, 2]];
  const GENRES = { 'Studio B': 'Synthwave', 'Hollow Arcade': 'Indie Rock', 'Glass Harbor': 'Ambient' };
  const bag = SONGS.flatMap((s) => Array(s[5]).fill(s));
  const yearNow = new Date().getFullYear();
  const history = (year) => {
    if (year > yearNow || year < yearNow - 1) return [];
    let x = year * 7919;
    const rnd = () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; };
    const out = [];
    for (let d = new Date(year, 0, 1); d.getFullYear() === year && d.getTime() < now; d = new Date(year, d.getMonth(), d.getDate() + 1)) {
      if (rnd() < 0.12) continue;
      for (let i = Math.floor(3 + rnd() * 14); i > 0; i--) {
        const [artist, album, nr, title, s] = bag[Math.floor(rnd() * bag.length)];
        const t = d.getTime() + (17 + rnd() * 6.5) * 36e5;
        if (t < now) out.push({ t, s, title, artist, album, genre: GENRES[artist], src: 'local', key: `p:C:\\Users\\you\\Music\\${artist}\\${album}\\${nr} ${title}.flac` });
      }
    }
    return out;
  };
  const Hopped = window.DemoLib && window.DemoLib.hopped, Charts = window.DemoLib && window.DemoLib.charts;

  return {
    friendsGet: async () => view(), friendsProfile: async (id) => { await wait(200); return copy(friends.find((f) => f.id === id).full); }, onFriends: listen('friends'), onFriendsChat: listen('friends-chat'),
    dbotLook: async (o) => { sheet = (o && o.sheet) || ''; return true; }, friendsShow: async () => view(),
    friendsMe: async () => ({ name: 'You', sheet, code: 'DEMO-NABBIT', lv: 18, s: 'playing', join: true, req: true, since: now - 300 * DAY, stats: { albums: 5, songs: 30, bytes: 9e8, secs: 7.4e5 }, top: [{ n: 'Studio B', plays: 34 }, { n: 'Hollow Arcade', plays: 29 }], playlists: [{ id: 'y1', name: 'Late Night Drive', count: 12 }] }),
    friendsChatGet: async (id) => { const f = friends.find((x) => x.id === id); f.unread = 0; return { msgs: copy(chats[id] || []), max: 500 }; },
    friendsChatSend: async (id, d) => { const m = msg(0, true, d); m.at = Date.now(); chats[id].push(m); return { msg: copy(m), queued: !friends.find((f) => f.id === id).online }; },
    friendsChatReact: async (id, mid, e) => { const m = chats[id].find((x) => x.id === mid); if (m) { if (e) m.re.me = e; else delete m.re.me; } return {}; }, friendsChatClear: async (id) => { chats[id] = []; return true; },
    friendsAdd: demoOnly, friendsJoin: demoOnly, friendsRequest: demoOnly, friendsPlPlay: demoOnly, friendsPlAdd: demoOnly, friendsCandidates: async () => [],
    friendsRemove: async (id) => { const i = friends.findIndex((f) => f.id === id); if (i >= 0) friends.splice(i, 1); return view(); }, friendsAnswer: async () => view(),
    histYears: async () => [yearNow, yearNow - 1], histRecap: async (year) => Hopped.recap(history(Number(year)), { year: Number(year) }),
    histCharts: async (year, month = null) => { const p = Charts.previous(year, month); return Charts.chart(Charts.inMonth(history(year), month), Charts.inMonth(history(p.year), p.month), { year, month }); },
  };
};
