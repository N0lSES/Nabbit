const test = require('node:test');
const assert = require('node:assert');
const G = require('../src/genre-mix');

test('genre mix: tags tidied into families', () => {
  const f = G.family;
  assert.equal(f('Alternative Rock'), 'Indie & Alternative');
  assert.equal(f('Grunge'), 'Rock');
  assert.equal(f('Trap'), 'Hip-Hop');
  assert.equal(f('Hip Hop/Rap'), 'Hip-Hop');
  assert.equal(f('Drum & Bass'), 'Electronic');
  assert.equal(f('Deep House'), 'Electronic');
  assert.equal(f('Synthpop'), 'Pop');
  assert.equal(f('Dance-Pop'), 'Pop');
  assert.equal(f('Pop'), 'Pop');
  assert.equal(f('Nu Metal'), 'Metal');
  assert.equal(f('Pop Punk'), 'Punk');
  assert.equal(f('R&B'), 'R&B & Soul');
  assert.equal(f('K-Pop'), 'K-Pop');
  assert.equal(f('Video Game Soundtrack'), 'Soundtrack');
  assert.equal(f('Reggaeton'), 'Latin');
  assert.equal(f(''), '');
  assert.equal(f('Podcast'), '');
});

test('genre mix: mixes for genres you have enough of, decade mixes that stand out, same all day', () => {
  const songs = [];
  for (let i = 0; i < 20; i++) songs.push({ path: `r${i}`, genre: i % 2 ? 'Alternative Rock' : 'Grunge', artist: i < 12 ? 'Nirvana' : 'Pearl Jam', year: 1991 + (i % 5) });
  for (let i = 0; i < 10; i++) songs.push({ path: `h${i}`, genre: 'Hip Hop', artist: 'Nas', year: 1994 });
  for (let i = 0; i < 30; i++) songs.push({ path: `h2${i}`, genre: 'Trap', artist: 'Future', year: 2016 });
  for (let i = 0; i < 3; i++) songs.push({ path: `j${i}`, genre: 'Jazz', artist: 'Miles Davis', year: 1959 });
  const a = G.build(songs, (t) => (t.path === 'h0' ? 50 : 0), { day: 100 });
  const titles = a.map((m) => m.title);
  assert.ok(titles.includes('Hip-Hop mix'));
  assert.ok(titles.includes('90s Hip-Hop'), titles.join(','));
  assert.ok(!titles.includes('Jazz mix')); // only 3
  const hh = a.find((m) => m.title === 'Hip-Hop mix');
  assert.equal(hh.count, 40);
  assert.match(hh.sub, /^Future, Nas/);
  // The same day → the same mixes; another day → shuffled differently.
  assert.deepEqual(G.build(songs, () => 0, { day: 100 }).map((m) => m.list.map((t) => t.path)), G.build(songs, () => 0, { day: 100 }).map((m) => m.list.map((t) => t.path)));
  assert.notDeepEqual(G.build(songs, () => 0, { day: 100 })[0].list.map((t) => t.path), G.build(songs, () => 0, { day: 101 })[0].list.map((t) => t.path));
});
