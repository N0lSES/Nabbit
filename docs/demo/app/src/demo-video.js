window.DEMO_VERSION = "0.9.0";
window.DEMO_APPS = [{"id":"streamtap","description":"Go Live gets silence from a DAW on ASIO, because the sound skips Windows. Put Streamtap last on your master: your audio passes through unchanged, and a copy plays through Windows so Discord or OBS can hear it.","after":["FL Studio: Options → Manage plugins → Find installed plugins. Other DAWs: scan for new plugins.","Put Nabbit Streamtap in the last slot of the Master track, with Make bridged off.","In Discord, Go Live, pick your DAW and turn Sound on."]},{"id":"poop-deck","description":"Drop in your own videos, hit Generate and get a YouTube Poop. Re-roll the cuts you don't like, or take over in the Vegas-style editor and the audio editor. 106 effects, Sparta remixes driven by MIDI, and VEG replace for Sony Vegas projects. Free for Windows, with a lighter version that runs in your browser.","after":["Get the Setup or the Portable download from its itch.io page (Windows 10 or 11, 64-bit), or run the lighter version there in your browser.","Drag videos onto Sources, then press Transcribe all my sources.","Press Generate, and Re-roll any cut you don't like.","Press Render this poop to save the MP4."]}];
// The interface demo's Video section, Movies & TV and Apps page: made-up films, shows and channels, with
// placeholder pictures. Every video plays the same sample clip. Used by demo.js (its fake backend).
window.DemoVideo = ({ wait, emit, listen }) => {
  const DAY = 864e5, now = Date.now(), V = 'C:\\Users\\you\\Videos\\';
  const still = (n) => `demo/still${((n - 1) % 8 + 8) % 8 + 1}.png`;
  const poster = (n) => `demo/poster${(n - 1) % 8 + 1}.png`;
  const copy = (x) => JSON.parse(JSON.stringify(x));

  // ---------- Films and shows ----------
  const GENRES = { 1: 'Mystery', 2: 'Drama', 3: 'Sci-Fi', 4: 'Adventure', 5: 'Comedy', 6: 'Thriller', 7: 'Documentary' };
  // title, kind, year, rating, genres, seasons (shows) or minutes (films), tagline, overview
  const TITLES = [
    ['The Long Orbit', 'movie', 2025, 8.1, [3, 6], 124, 'Forty years out. Forty years back.', 'A cargo pilot on a forty-year run wakes to find her ship has turned around, and nobody on board remembers giving the order.'],
    ['Paper Lighthouse', 'tv', 2024, 8.6, [1, 2, 3], [8, 8], 'Somebody is still writing.', 'After a storm takes out the mainland cable, the four people left on a lighthouse island start getting messages on a printer that was never plugged in.'],
    ['Neon Static', 'movie', 2026, 7.4, [6, 3], 108, 'Stay on the line.', 'A late-night radio host keeps getting the same caller, one day earlier every time.'],
    ['Ember Season', 'tv', 2026, 7.7, [2, 4], [6], 'The fire moves on. They don\'t.', 'Three sisters run the last lookout tower in a forest that burns a little closer each year.'],
    ['Exit 47', 'movie', 2025, 7.9, [1, 6], 97, 'It isn\'t on the map.', 'Four strangers take the same motorway exit and find themselves in a town that only exists between midnight and five.'],
    ['Glass Desert', 'tv', 2023, 8, [4, 3], [10, 8], 'Tread lightly.', 'A survey team crosses a desert of melted sand, looking for whoever turned it to glass.'],
    ['Violet Hour', 'movie', 2026, 7.1, [2], 112, 'Last light, every night.', 'A lighting technician and a stage actor only ever meet in the hour before the show.'],
    ['Northbound', 'tv', 2025, 8.2, [4, 7], [6], 'One train. No timetable.', 'Six passengers, one unheated sleeper train and the longest railway in the world.'],
    ['Arcade Ghosts', 'tv', 2023, 8.3, [5, 1], [8], 'Insert coin to continue.', 'Two brothers inherit a seaside arcade where the high scores keep changing overnight.'],
    ['Salt Country', 'movie', 2023, 7.8, [2, 4], 131, 'Everything here was sea once.', 'A cartographer comes home to map a valley that is quietly filling with water.'],
    ['Low Tide', 'movie', 2022, 7.2, [6], 94, 'It goes out. It comes back.', 'A diver finds her own watch on a wreck that sank in 1911.'],
    ['The Pine Road', 'tv', 2021, 8.4, [2, 1], [5, 6], 'Nobody drives it twice.', 'A mail carrier starts delivering letters to a house that burned down before she was born.'],
    ['Umbrella Street', 'movie', 2019, 8, [5, 2], 101, 'Chance of everything.', 'It has rained on one street for eleven years. The people who live there would like it to stay that way.'],
    ['Moss & Bone', 'movie', 2024, 6.9, [7], 88, 'Slow is a kind of fast.', 'A year in an old forest, filmed one metre at a time.'],
    ['Half Light', 'tv', 2025, 7.9, [6, 2], [7], 'Wait until it\'s dark enough.', 'A detective who only works at dusk takes on a case that happened at noon.'],
    ['Second Moon', 'tv', 2022, 7.5, [3, 5], [9, 9], 'Now taking reservations.', 'The staff of a failing hotel on the moon learn that somebody has built a nicer one next door.'],
  ].map(([title, kind, year, rating, genres, n, tagline, overview], i) => ({ id: i + 1, title, kind, year, rating, genres, tagline, overview, poster: poster(i || 6), backdrop: `demo/wide${i % 2 ? 1 : 2}.png`, runtime: kind === 'movie' ? n : 44, eps: kind === 'tv' ? n : null }));
  const cardOf = ({ genres, tagline, runtime, eps, ...c }) => ({ ...c });
  const byId = (id) => TITLES.find((t) => t.id === Number(id));
  const pick = (...names) => names.map((n) => cardOf(TITLES.find((t) => t.title === n)));
  const PEOPLE = ['Mara Quill', 'Tobias Renn', 'Priya Sandoval', 'Oskar Lindqvist', 'Nell Abara', 'Jun Hadley', 'Ines Calloway', 'Theo Marchetti', 'Sunniva Dahl', 'Caleb Oduya', 'Rosa Winterbourne', 'Kit Yamane'].map((name, i) => ({ id: i + 1, name, photo: '' }));
  const ROLES = ['Edie', 'Walt', 'June', 'The Keeper', 'Radio Voice', 'Captain Hale', 'Moss', 'Ada'];
  const castOf = (t) => Array.from({ length: 7 }, (_, i) => ({ ...PEOPLE[(t.id * 5 + i * 3 + (i > 3 ? 1 : 0)) % PEOPLE.length], role: ROLES[(t.id + i) % ROLES.length], eps: t.eps ? t.eps.reduce((a, b) => a + b, 0) : null }))
    .filter((p, i, a) => a.findIndex((q) => q.id === p.id) === i);
  const EPS = [['Dead Air', 'The storm takes the cable, the boat and the last good radio.'], ['The Printer', 'A page comes out of a machine nobody plugged in. It has today\'s date on it.'], ['Low Water', 'The tide goes out further than the charts say it can.'],
    ['Forty Steps', 'Someone has been counting the stairs, and the number keeps changing.'], ['A Light in the Fog', 'Two lights answer the lamp. Only one of them should be there.'], ['Mail Day', 'The supply boat arrives a week early, with no one aboard.'],
    ['The Keeper\'s Log', 'A missing logbook turns up in the wrong handwriting.'], ['Landfall', 'The mainland finally calls back.'], ['Second Shift', 'Everyone swaps jobs for a day, and nobody wants theirs back.'], ['Long Way Round', 'The short cut turns out to be neither.']];

  // ---------- Your videos ----------
  const art = new Map(), files = [], done = { t: 2600, d: 2640, done: true };
  const add = (p, n, days, size, seen, more) => { const file = V + p; art.set(file, still(n)); const f = { file, name: p.split('\\').pop(), size, at: now - days * DAY, seen: seen || null, ...more }; files.push(f); return f; };
  const show = (name, seasons, days, seenTo, first) => {
    let i = 0;
    const s = seasons.map((count, k) => ({ n: k + 1, eps: Array.from({ length: count }, (_, j) => {
      const seen = i < seenTo ? done : i === seenTo && seenTo % 1 === 0 && name === 'Paper Lighthouse' ? { t: 1150, d: 2640, done: false } : null;
      i++;
      const f = add(`Shows\\${name}\\Season ${k + 1}\\${name} S0${k + 1}E0${j + 1}.mkv`, first + i, days - i / 10, 8.4e8 + j * 1.7e7, seen);
      return { ...f, show: name, key: name.toLowerCase(), season: k + 1, ep: j + 1, ep2: null, title: '' };
    }) }));
    const eps = s.flatMap((x) => x.eps);
    return { key: name.toLowerCase(), name, count: eps.length, seasons: s, watched: seenTo, upNext: eps[Math.min(seenTo, eps.length - 1)].file, at: seenTo ? now - days * 36e5 : 0 };
  };
  const shows = [show('Arcade Ghosts', [8], 60, 0, 2), show('Northbound', [6], 20, 3, 4), show('Paper Lighthouse', [8, 8], 12, 10, 4), show('The Pine Road', [5], 70, 1, 0)];
  files.length = 0;
  const film = (title, year, n, days, size, seen) => add(`Movies\\${title} (${year}).mkv`, n, days, size, seen, { movie: { title, year } });
  film('The Long Orbit', 2025, 1, 3, 6.1e9, { t: 3900, d: 7440, done: false }); film('Salt Country', 2023, 5, 15, 5e9); film('Violet Hour', 2026, 6, 2, 7e9); film('Low Tide', 2022, 7, 50, 4e9, done); film('Exit 47', 2025, 8, 26, 5e9);
  const meta = {};
  const yt = (title, channel, id, n, days, seen) => { const f = add(`Nabbit\\Videos\\${title}.mp4`, n, days, 3.1e8 + n * 2e7, seen); meta[f.file] = { channel, channelId: id, sub: id, title, uploaded: new Date(now - days * DAY).toISOString().slice(0, 10).replace(/-/g, '') }; };
  yt('Building a synth from a toaster', 'Bench Notes', 'UCa', 2, 1); yt('Why old game music still works', 'Bench Notes', 'UCa', 3, 4, { t: 410, d: 1210, done: false }); yt('Repairing a 1989 sampler', 'Bench Notes', 'UCa', 7, 9);
  yt('48 hours on the coast road', 'Slow Miles', 'UCb', 6, 2); yt('The last night train north', 'Slow Miles', 'UCb', 4, 6); yt('Camping under a meteor shower', 'Slow Miles', 'UCb', 8, 12, done);
  add('Nabbit\\Videos\\holiday drone cut.mp4', 5, 5, 8e8); add('Nabbit\\Trimmed\\concert encore.mp4', 1, 8, 4e8);
  const follow = (id, name) => ({ id, feedId: id, kind: 'channel', name, url: `https://www.youtube.com/channel/${id}`, keep: 5, days: 0, quality: '1080', shorts: false, last: now - 36e5, error: '', added: now - 40 * DAY, folder: `${V}Nabbit\\Videos\\Channels\\${name}` });
  const home = { follows: [follow('UCa', 'Bench Notes'), follow('UCb', 'Slow Miles')], prefs: { recs: 'public', hidden: [] }, meta, laterDir: '', checking: false };
  const rec = (n, title, channel, duration, views, hours) => ({ id: `demo-still${n}`, title, channel, duration, views, published: now - hours * 36e5 });
  let recs = { mode: 'public', signedIn: false, busy: false, groups: [
    { key: 'ch', title: 'More from channels you watch', items: [rec(5, 'I built a drum machine out of a door', 'Bench Notes', 1124, 412e3, 20), rec(8, 'Every ferry in the country, in one week', 'Slow Miles', 2350, 128e4, 50), rec(1, 'The quietest road I could find', 'Slow Miles', 1710, 236e3, 90), rec(3, 'Circuit bending for beginners', 'Bench Notes', 905, 87e3, 130), rec(7, 'Fixing the synth everyone gave up on', 'Bench Notes', 1490, 64e4, 200)] }] };
  const all = () => [...files, ...shows.flatMap((s) => s.seasons.flatMap((x) => x.eps))];
  const fileOf = (f) => all().find((x) => x.file === f);
  const epOf = (f) => { const m = /\\([^\\]+) S(\d+)E(\d+)\.mkv$/.exec(f); return m ? { show: m[1], key: m[1].toLowerCase(), season: Number(m[2]), ep: Number(m[3]), ep2: null, title: '' } : null; };
  let list = [];
  const mustBeReal = (what) => async () => { throw new Error(`The demo can't ${what}. It works in Nabbit itself.`); };

  // ---------- The Apps page ----------
  const apps = [
    { id: 'streamtap', kind: 'vst3', name: 'Nabbit Streamtap', tagline: 'Lets Discord hear your DAW while it uses ASIO', picture: 'demo/streamtap.png', page: 'https://github.com/N0lSES/Nabbit-Streamtap', panel: 'streamtap', installed: true, version: '1.0.0', latest: '1.0.0', size: 412e3, notes: 'https://github.com/N0lSES/Nabbit-Streamtap/releases' },
    { id: 'poop-deck', kind: 'link', name: 'Poop Deck', tagline: 'Turns your clips into YouTube Poops', picture: 'demo/poopdeck.jpg', page: 'https://matt-404.itch.io/poop-deck', panel: '', installed: false, version: '', latest: '', size: 0, notes: '' },
  ].map((a) => ({ ...(window.DEMO_APPS || []).find((x) => x.id === a.id), error: '', update: false, canOpen: false, busy: '', supported: true, ...a }));
  const appOf = (id) => apps.find((a) => a.id === id);
  let device = '';

  return {
    vpShows: async () => copy({ folders: [`${V}Shows`, `${V}Movies`, `${V}Nabbit`], shows, rest: files.slice().sort((a, b) => b.at - a.at), count: all().length }),
    vpList: async () => ({ going: all().filter((f) => f.seen && !f.seen.done).sort((a, b) => (epOf(b.file) ? 1 : 0) - (epOf(a.file) ? 1 : 0)).map((f) => ({ file: f.file, name: f.name, t: f.seen.t, d: f.seen.d, ep: epOf(f.file) })), files: [], root: `${V}Nabbit\\Videos` }),
    vpStill: async (f) => art.get(f) || still(1), vpPoster: async () => null, vpStrip: async (f) => { const n = Number((/still(\d)/.exec(art.get(f) || '') || [0, 1])[1]); return [0, 1, 2, 3].map((i) => still(n + i)); },
    vpOpen: async (file) => ({ id: 'demo', url: 'demo/clip.mp4', resume: null, info: { file, format: 'mov,mp4', duration: 12, size: (fileOf(file) || {}).size || 213676, title: '', video: { codec: 'h264', profile: 'High', level: 31, pix: 'yuv420p', width: 960, height: 540, sar: '1:1', fps: 30, rotate: 0 }, audio: [{ n: 0, codec: 'aac', profile: 'LC', lang: null, title: '', ch: 1, def: true }], subs: [], external: [], chapters: [] } }),
    vpSrc: async () => ({ mode: 'direct', url: 'demo/clip.mp4', offset: 0 }),
    vpNear: async (file) => { const ep = epOf(file), s = ep && shows.find((x) => x.name === ep.show), e = s ? s.seasons.flatMap((x) => x.eps) : [], i = e.findIndex((x) => x.file === file); const one = (x) => (x ? { file: x.file, name: x.name, ep: epOf(x.file) } : null); return { prev: one(e[i - 1]), next: one(i < 0 ? null : e[i + 1]), index: i, count: e.length }; },
    vpMark: async (file, on) => { for (const f of [...files, ...shows.flatMap((s) => s.seasons.flatMap((x) => x.eps))]) if (f.file === file) f.seen = on ? done : null; return true; },
    vpForget: async (file) => { const f = fileOf(file); if (f) f.seen = null; return true; },
    vpThumbs: async () => null, vpSubs: async () => [], vpShot: mustBeReal('save screenshots'), vpPick: async () => null, vpFolderAdd: async () => null, vpFolderRemove: async () => true, vpFxFolder: async () => null,
    ytHome: async () => copy(home), ytRecs: async () => copy(recs), ytRecsMode: async (mode) => { recs = { ...recs, mode, signedIn: false }; return copy(recs); },
    ytRecsHide: async (id) => { for (const g of recs.groups) g.items = g.items.filter((x) => x.id !== id); return true; },
    ytDownloads: async () => [], ytInfo: async () => null, ytSponsor: async () => [], ytGet: mustBeReal('download videos'), ytFollow: mustBeReal('follow channels'), ytSubs: mustBeReal('read your subscriptions'), ytCheck: async () => true,

    mtvConfig: async () => ({ ownKey: false, region: 'US', servers: [] }), mtvRegion: async (region) => ({ ownKey: false, region, servers: [] }), mtvKey: mustBeReal('save a key'), mtvServerAdd: mustBeReal('connect to a server'),
    mtvHome: async () => { await wait(250); return [
      { title: 'Trending this week', items: pick('The Long Orbit', 'Paper Lighthouse', 'Neon Static', 'Ember Season', 'Exit 47', 'Glass Desert', 'Violet Hour', 'Northbound', 'Arcade Ghosts') },
      { title: 'Popular films', items: pick('Salt Country', 'Umbrella Street', 'Moss & Bone', 'Low Tide', 'Exit 47', 'The Long Orbit', 'Neon Static') },
      { title: 'Popular shows', items: pick('The Pine Road', 'Half Light', 'Second Moon', 'Arcade Ghosts', 'Glass Desert', 'Northbound') }]; },
    mtvSearch: async (q) => { const s = String(q).toLowerCase(); return { titles: TITLES.filter((t) => t.title.toLowerCase().includes(s)).map(cardOf), people: PEOPLE.filter((p) => p.name.toLowerCase().includes(s)).map((p) => ({ ...p, dept: 'Acting' })) }; },
    mtvGenre: async (kind, id) => TITLES.filter((t) => t.kind === kind && t.genres.includes(Number(id))).map(cardOf),
    mtvTitle: async (kind, id) => {
      const t = byId(id);
      await wait(150);
      return { ...cardOf(t), original: '', cert: t.kind === 'tv' ? 'TV-14' : 'PG-13', runtime: t.runtime, tagline: t.tagline, genreIds: t.genres.map((g) => ({ id: g, name: GENRES[g] })), by: [PEOPLE[(t.id + 5) % PEOPLE.length].name], next: null, trailer: null, imdb: '', providers: null,
        seasons: t.eps ? t.eps.map((eps, i) => ({ n: i + 1, eps })) : [], cast: castOf(t), related: TITLES.filter((x) => x !== t && x.genres.some((g) => t.genres.includes(g))).slice(0, 8).map(cardOf) };
    },
    mtvSeason: async (id, n) => { const t = byId(id); return { eps: Array.from({ length: (t.eps || [])[n - 1] || 0 }, (_, i) => { const [name, overview] = EPS[(i + (t.id - 2) * 3 + (n - 1) * 5 + 30) % EPS.length]; return { n: i + 1, name, overview, runtime: 44, date: new Date(Date.UTC(t.year + n - 1, 2, 4 + i * 7)).toISOString().slice(0, 10), still: still(t.id + i + n * 3) }; }) }; },
    mtvPerson: async (id) => { const p = PEOPLE.find((x) => x.id === Number(id)); return { ...p, bio: `${p.name} is made up, like everyone else in this demo.`, born: '', place: '', known: TITLES.filter((t) => castOf(t).some((x) => x.id === p.id)).map(cardOf) }; },
    mtvWhere: async (kind) => (kind === 'tv' ? {} : []), mtvHave: async () => ({ movie: [], tv: [] }), mtvList: async () => copy(list),
    mtvListSet: async (c, on) => { list = list.filter((x) => !(x.kind === c.kind && x.id === c.id)); if (on) list.unshift(cardOf(byId(c.id))); return copy(list); },

    appsList: async () => copy(apps), onAppsProgress: listen('apps-progress'),
    appsInstall: async (id) => { const a = appOf(id); for (const text of ['Getting ready…', 'Downloading… 38%', 'Downloading… 84%', 'Windows is asking for permission…']) { emit('apps-progress', { id, text }); await wait(500); } emit('apps-progress', { id, text: '' }); a.installed = true; a.version = a.latest; return copy(a); },
    appsRemove: async (id) => { const a = appOf(id); emit('apps-progress', { id, text: 'Removing…' }); await wait(700); emit('apps-progress', { id, text: '' }); a.installed = false; a.version = ''; return copy(a); },
    appsStreamtap: async () => ({ device, hosts: ['FL64.exe'], status: `Playing to: ${device || 'CABLE Input'} (48000 Hz, about 40 ms delay)` }), appsStreamtapDevice: async (name) => { device = name; return { device, hosts: ['FL64.exe'], status: `Playing to: ${device || 'CABLE Input'} (48000 Hz, about 40 ms delay)` }; },
  };
};
