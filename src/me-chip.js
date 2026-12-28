// You, at the bottom of the sidebar: your account's name and your Nabbit's head as he looks now (hat, glasses and all).
// A click opens Friends on your own profile. (The version number is in Settings, at the bottom of its list.)
(() => {
  'use strict';
  const chip = document.getElementById('me-chip'), api = window.api;
  if (!chip || !api) return;
  const name = chip.querySelector('.me-name'), head = chip.querySelector('canvas');
  chip.addEventListener('click', () => { if (window.Friends) window.Friends.me(); });
  async function who() {
    const a = api.accountGet ? await api.accountGet().catch(() => null) : null;
    let n = (a && a.user) || '';
    if (!n && api.friendsMe) { const m = await api.friendsMe().catch(() => null); n = (m && m.name) || ''; } // (no account made: your bot's name)
    name.textContent = n || 'Your Nabbit';
    chip.title = `${n || 'Your Nabbit'}: your profile, as friends see it`; chip.setAttribute('aria-label', chip.title);
  }
  // His head: the rows above his body, without the empty edges, one of his pixels to one of the page's.
  const NECK = 26; let drawn = '';
  function face() {
    const N = window.NabbitPet; if (!N || !N.profileArt || document.hidden || N.lookKey === drawn) return;
    drawn = N.lookKey;
    const c = N.profileArt().stand, w = c.width, d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, NECK).data;
    let x0 = w, x1 = -1, y0 = NECK, y1 = -1;
    for (let y = 0; y < NECK; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] >= 128) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    if (x1 < 0) return;
    head.width = x1 - x0 + 1; head.height = y1 - y0 + 1; head.style.width = `${head.width}px`; head.style.height = `${head.height}px`;
    head.getContext('2d').drawImage(c, -x0, -y0);
  }
  who(); face(); setInterval(face, 2000); // (clothes changed)
  addEventListener('nabbit-account', who); // (account-ui.js)
  if (api.onSettings) api.onSettings(() => who());
})();
