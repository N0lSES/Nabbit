const test = require('node:test');
const assert = require('node:assert');
const N = require('../lib/player/new-releases');

const page = (name, weight, tiles) => ({ name, weight, url: `https://music.youtube.com/channel/${name}`, sections: [{ kind: 'songs', items: [] }, { kind: 'tiles', title: 'Albums', items: tiles }] });
const t = (title, kind, year, url = title) => ({ type: 'albums', kind, title, year: year == null ? null : String(year), url: `https://music.youtube.com/browse/${url}`, thumbnail: 'https://x/y.jpg' });

test('new releases: this year only (and last year early on), newest, most played artist first', () => {
  const pages = [
    page('Quiet', 2, [t('Q1', 'Single', 2026), t('Old', 'Album', 2019)]),
    page('Loud', 9, [t('L1', 'Album', 2026), t('L2', 'Single', 2026), t('Last year', 'EP', 2025), { type: 'playlists', title: 'P', url: 'u', year: '2026' }]),
  ];
  const nov = N.pick(pages, { year: 2026, month: 10 });
  assert.deepStrictEqual(nov.map((x) => x.title), ['L1', 'L2', 'Q1']);
  assert.strictEqual(nov[0].artist, 'Loud');
  assert.deepStrictEqual(nov[0].artistLinks, [{ name: 'Loud', url: 'https://music.youtube.com/channel/Loud' }]);
  const feb = N.pick(pages, { year: 2026, month: 1 });
  assert.deepStrictEqual(feb.map((x) => x.title), ['L1', 'L2', 'Q1', 'Last year']);
});

test('new releases: the same release on two pages once; nothing new, nothing', () => {
  const pages = [page('A', 1, [t('Collab', 'Single', 2026, 'same')]), page('B', 5, [t('Collab', 'Single', 2026, 'same')])];
  assert.strictEqual(N.pick(pages, { year: 2026, month: 6 }).length, 1);
  assert.deepStrictEqual(N.pick([page('A', 1, [t('Old', 'Album', 2001)])], { year: 2026, month: 6 }), []);
  assert.deepStrictEqual(N.pick([null, {}], { year: 2026, month: 6 }), []);
});
