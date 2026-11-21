// SoundCloud: a download button in the track / album / playlist's action row — between Add (+) and
// More (…) in the newer layout, at the end of the icon buttons (after Add to Next up) in the classic one —
// sending the page to Nabbit's Music Downloader.
// The button is a copy of SoundCloud's own More button (so it looks native) with Nabbit's icon.
// SoundCloud's page is a React app: the button is only added once the page has finished starting up
// (adding it earlier can break the page), it never moves or removes SoundCloud's own elements, and
// it's simply added again if SoundCloud redraws the row.
(function () {
  const style = document.createElement('style');
  style.textContent = `
    [data-nabbit-sc][data-state="ok"], [data-nabbit-sc] [data-state="ok"] { color: #4ade80 !important; }
    [data-nabbit-sc][data-state="err"], [data-nabbit-sc] [data-state="err"] { color: #f87171 !important; }
    /* Classic layout: SoundCloud draws its icons with ::before; ours is an inline SVG instead. */
    .nabbit-classic { text-indent: 0 !important; display: inline-flex !important; align-items: center; justify-content: center; }
    .nabbit-classic::before { display: none !important; }
    .nabbit-classic svg { display: block; }`;
  document.documentElement.append(style);

  // soundcloud.com/<user>/<track> or /<user>/sets/<set> (not the user's tabs or site pages).
  const RESERVED = /^(discover|stream|feed|search|upload|you|messages|notifications|settings|charts|pages|terms-of-use|imprint|people|tags|pro|mobile|jobs|creators|artists|signin|logout|popular|connect|home|library|artist-studio)$/;
  const USER_TABS = /^(tracks|albums|sets|reposts|likes|followers|following|popular-tracks|comments|spotlight)$/;
  // SoundCloud's newer layout shows the track inside a frame at soundcloud.com/n/<user>/<track>;
  // the script runs there too (all_frames), and "/n" is dropped from the link it sends.
  // Only a visible frame showing a track / playlist counts (SoundCloud also keeps a hidden
  // "/n/pages/standby" frame around on classic pages).
  const embeddedPage = () => [...document.querySelectorAll('iframe[src*="soundcloud.com/n/"], iframe[src^="/n/"]')].some((f) => {
    let parts;
    try { parts = new URL(f.src, location.href).pathname.split('/').filter(Boolean).slice(1); } catch { return false; }
    if (parts.length < 2 || parts[0] === 'pages' || RESERVED.test(parts[0])) return false;
    const r = f.getBoundingClientRect();
    return r.width > 200 && r.height > 200;
  });
  function soundUrl() {
    if (window.top === window && embeddedPage()) return null; // the frame inside handles it
    let parts = location.pathname.split('/').filter(Boolean);
    if (window.top !== window && parts[0] === 'n') parts = parts.slice(1);
    if (parts.length < 2 || RESERVED.test(parts[0])) return null;
    if (parts[1] === 'sets' ? parts.length < 3 : USER_TABS.test(parts[1])) return null;
    const keep = parts[1] === 'sets' ? parts.slice(0, 3) : parts.slice(0, 2);
    return `https://soundcloud.com/${keep.join('/')}`;
  }

  // The track's "More" button: a visible button labelled More (or More options / actions …) that sits
  // near the track's other action buttons (Repost, Share …) — in the same row, or a few wrappers up.
  // Returns { more, item } where item is the More button's slot in the row.
  const label = (el) => (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || '').trim();
  const MORE = /^(more|more options|more actions|show more actions|more track actions)$/i;
  const ACTIONS = /repost|share|copy link|add to (next up|playlist)|^like$/i;
  function findMore() {
    const buttons = document.querySelectorAll('button, [role="button"], a[aria-label]');
    for (const more of buttons) {
      if (more.closest('[data-nabbit-sc]')) continue;
      if (!(more.classList.contains('sc-button-more') || MORE.test(label(more))) || inList(more)) continue;
      const r = more.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      let item = more;
      for (let i = 0; item.parentElement && i < 4; i++, item = item.parentElement) {
        const row = item.parentElement;
        const hasActions = [...row.querySelectorAll('button, [role="button"]')].some((b) => b !== more && ACTIONS.test(label(b)));
        if (hasActions) return { more, item };
      }
    }
    return null;
  }

  // No More button (album / playlist pages): the row's last action, "Add to Next up" (or Copy link /
  // Share), with the button added after it. Returns { more, item } like findMore.
  const LAST = [/add to next up/i, /copy link/i, /^share$/i];
  // Track lists on album pages have their own (hover) action buttons per track: skip those.
  const inList = (el) => !!el.closest('[class*="trackList"], [class*="soundList"], [class*="trackItem"], [class*="TrackItem"], [class*="compactTrack"]');
  function findLast() {
    const buttons = [...document.querySelectorAll('button, [role="button"], a[aria-label], a[title]')]
      .filter((b) => !b.closest('[data-nabbit-sc]') && !inList(b) && b.getClientRects().length);
    for (const re of LAST) {
      for (const more of buttons) {
        if (!re.test(label(more))) continue;
        let item = more;
        for (let i = 0; item.parentElement && i < 4; i++, item = item.parentElement) {
          const row = item.parentElement;
          const others = [...row.querySelectorAll('button, [role="button"], a')].filter((b) => b !== more && !b.closest('[data-nabbit-sc]'));
          if (others.some((b) => /^(like|liked|unlike|repost|reposted)$/i.test(label(b)) || ACTIONS.test(label(b)))) return { more, item };
        }
      }
    }
    return null;
  }

  // Once per page, if no row was found: describe the page's clickable things, so the layout can be matched.
  let reported = '';
  function reportMissing() {
    if (reported === location.pathname) return;
    reported = location.pathname;
    const describe = (el) => {
      const cls = typeof el.className === 'string' ? el.className.split(/\s+/).filter(Boolean).slice(0, 2).join('.') : '';
      const bits = [el.tagName.toLowerCase() + (cls ? '.' + cls : '')];
      for (const a of ['aria-label', 'title', 'data-testid', 'role']) if (el.getAttribute(a)) bits.push(`${a}=${el.getAttribute(a)}`);
      const text = (el.textContent || '').trim().slice(0, 20);
      if (text) bits.push(`"${text}"`);
      return bits.join(' ');
    };
    const els = [...document.querySelectorAll('button, [role="button"], [aria-label], [data-testid], svg')]
      .filter((el) => { const r = el.getBoundingClientRect(); return r.width && r.height && r.top < 1200; })
      .map((el) => (el.tagName.toLowerCase() === 'svg' && el.parentElement ? el.parentElement : el));
    const unique = [...new Set(els)].slice(0, 80).map(describe);
    const shadows = [...document.querySelectorAll('*')].filter((el) => el.shadowRoot).length;
    const frames = [...document.querySelectorAll('iframe')].map((f) => (f.src || '(no src)').slice(0, 80));
    console.info(`Nabbit: no Repost/More row found. Buttons: ${document.querySelectorAll('button').length}, shadow roots: ${shadows}, frames: ${JSON.stringify(frames)}. Elements:\n` + unique.join('\n'));
  }

  let missingTimer = null;
  // "Stream Obey Me by Olswel | Listen online for free on SoundCloud" → "Obey Me by Olswel"
  const pageTitle = () => (window.top === window ? document.title : (() => { try { return window.top.document.title; } catch { return document.title; } })())
    .replace(/^Stream\s+/i, '').replace(/\s*\|\s*Listen.*$/i, '').replace(/\s*\|\s*SoundCloud$/i, '').trim();

  // A copy of the More button's slot, with Nabbit's icon and click.
  function make(found) {
    const copy = found.item.cloneNode(true);
    copy.setAttribute('data-nabbit-sc', '');
    copy.removeAttribute('id');
    copy.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
    const btn = copy.matches('button, [role="button"], a') ? copy : copy.querySelector('button, [role="button"], a') || copy;
    for (const a of ['aria-haspopup', 'aria-expanded', 'aria-controls', 'aria-describedby', 'href']) btn.removeAttribute(a);
    // Classic buttons draw their icon from their action class (sc-button-more …): drop it.
    if (btn.classList.contains('sc-button')) {
      [...btn.classList].filter((c) => /^sc-button-/.test(c) && !/^sc-button-(small|medium|large|secondary|icon|responsive)$/.test(c)).forEach((c) => btn.classList.remove(c));
      btn.classList.add('nabbit-classic');
    }
    btn.setAttribute('aria-label', 'Download with Nabbit');
    btn.setAttribute('title', 'Download with Nabbit');
    btn.dataset.title = 'Download with Nabbit';
    // Swap the "…" icon (or text) for Nabbit's download arrow, at the same size.
    const old = btn.querySelector('svg');
    const ref = found.more.querySelector('svg');
    const size = (ref && Math.round(ref.getBoundingClientRect().width)) || (btn.classList.contains('nabbit-classic') ? 16 : 20);
    const tmp = document.createElement('span');
    tmp.innerHTML = NABBIT_ICON;
    const icon = tmp.firstChild;
    icon.setAttribute('width', size);
    icon.setAttribute('height', size);
    if (old) old.replaceWith(icon);
    else { btn.textContent = ''; btn.append(icon); }
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const url = soundUrl();
      if (url) nabbitMenu(btn, { url, mode: 'music', title: pageTitle(), isList: /\/sets\//.test(url) });
    }, true);
    copy.addEventListener('pointerdown', (e) => e.stopPropagation(), true);
    return copy;
  }

  // Classic layout (album / playlist pages): an icon button group with Like, Repost, Share, Copy link,
  // Add to Next up … and no More button. The button goes at the end of that group.
  function findClassic() {
    for (const group of document.querySelectorAll('.sc-button-group')) {
      if (inList(group) || !group.querySelector('.sc-button-like') || !group.querySelector('.sc-button-repost, .sc-button-share, .sc-button-copylink')) continue;
      if (group.getClientRects().length) return group; // (rendered, not display: none)
    }
    return null;
  }
  // A copy of the group's last button, minus its own icon and action, with Nabbit's.
  function makeClassic(group) {
    const sample = [...group.querySelectorAll('button, a.sc-button')].pop();
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = [...sample.classList].filter((c) => /^sc-button(-(small|medium|large|secondary|icon|responsive))?$/.test(c)).join(' ') + ' nabbit-classic';
    btn.setAttribute('data-nabbit-sc', '');
    btn.setAttribute('aria-label', 'Download with Nabbit');
    btn.title = btn.dataset.title = 'Download with Nabbit';
    const r = sample.getBoundingClientRect();
    Object.assign(btn.style, { width: `${Math.round(r.width)}px`, height: `${Math.round(r.height)}px`, padding: '0' });
    btn.innerHTML = NABBIT_ICON;
    const icon = btn.querySelector('svg');
    icon.setAttribute('width', 16);
    icon.setAttribute('height', 16);
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const url = soundUrl();
      if (url) nabbitMenu(btn, { url, mode: 'music', title: pageTitle(), isList: /\/sets\//.test(url) });
    }, true);
    return btn;
  }

  const where = window.top === window ? 'page' : 'frame';
  console.info(`Nabbit: SoundCloud button script running (${where}, ${location.pathname})`);
  const added = (how, el) => console.info(`Nabbit: download button added ${how}`, el);

  // Wait until the page has loaded and settled before touching it.
  let settled = false;
  const settle = () => setTimeout(() => { settled = true; update(); }, 1500);
  if (document.readyState === 'complete') settle(); else window.addEventListener('load', settle, { once: true });

  function update() {
    const existing = document.querySelector('[data-nabbit-sc]');
    if (!soundUrl()) { if (existing) existing.remove(); return; }
    if (!settled) return;
    const last = findMore() ? null : findLast();
    if (last) {
      if (existing && existing.previousElementSibling === last.item) return;
      if (existing) existing.remove();
      last.item.after(make(last));
      added(`after "${label(last.more)}"`, last.item);
      return;
    }
    const found = findMore();
    if (!found) {
      const group = findClassic();
      if (group) {
        if (existing && existing.parentElement === group) return;
        if (existing) existing.remove();
        group.append(makeClassic(group));
        added('at the end of the button group', group);
        return;
      }
      if (!missingTimer) missingTimer = setTimeout(() => { missingTimer = null; if (soundUrl() && !findMore() && !findLast() && !findClassic()) reportMissing(); }, 4000);
      return;
    }
    // Already in place, just before More.
    if (existing && existing.nextElementSibling === found.item) return;
    if (existing) existing.remove();
    found.item.before(make(found));
    added(`before "${label(found.more)}"`, found.item);
  }

  nabbitWatch(update);
})();
