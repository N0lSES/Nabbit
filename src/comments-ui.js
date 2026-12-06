// Comments (Player → beside the song, under Related): the song's comments, read only — Top or
// Newest, more as you ask, and a comment's replies under it. SoundCloud's come first when it has the
// song, each at its moment in the track (click it to jump there, when it's the same recording playing). Your files, SoundCloud and your server's
// songs are found on YouTube Music first, and an audio track shows its music video's comments
// (main.js: yt-comments). A drop-down, open or closed as you left it.
(() => {
  const $ = (id) => document.getElementById(id);
  const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k != null && k !== '' && k !== false)); return n; };
  const errText = (e) => String((e && e.message) || e || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  const sec = $('lp-sec-comments'), box = $('lp-comments'), sub = $('lp-com-sub');
  if (!sec || !box) return;
  const KEY = 'nabbit.lpComments';
  try { if (localStorage.getItem(KEY) === '1') sec.open = true; } catch { /* closed */ }
  sec.addEventListener('toggle', () => { try { localStorage.setItem(KEY, sec.open ? '1' : '0'); } catch { /* not kept */ } if (sec.open) load(); });

  let shownFor = '', seq = 0, sameTrack = false;
  const clock = (s) => { s = Math.max(0, Math.round(Number(s) || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const note = (text) => h('p', { className: 'lp-nolyr', textContent: text });
  async function load(force = false) {
    const P = window.Player, id = (P && P.songId) || '';
    if (!sec.open) return;
    if (!id) { shownFor = ''; box.textContent = ''; sub.textContent = 'SoundCloud · YouTube'; box.append(note('Play something to see its comments.')); return; }
    if (id === shownFor && !force) return;
    shownFor = id;
    // Data saver: only when you ask.
    if (!force && (window.NabbitLite && window.NabbitLite.dataSaver)) { ++seq; sub.textContent = 'SoundCloud · YouTube'; window.NabbitLite.waitNote(box, 'comments', () => load(true)); return; }
    const my = ++seq, now = P.nowInfo || {};
    box.textContent = '';
    sub.textContent = 'SoundCloud · YouTube';
    if (!window.api || !window.api.ytComments) { box.append(note('Comments aren’t available here.')); return; }
    box.append(note('Loading comments…'));
    let r;
    try { r = await window.api.ytComments({ url: now.url || '', title: now.title || '', artist: String(now.artist || '').split(/\s*;\s*/)[0], duration: now.duration || 0 }); } catch (e) {
      if (my !== seq) return;
      box.textContent = '';
      const again = h('button', { type: 'button', className: 'link-btn', textContent: 'Try again' });
      again.onclick = () => load(true);
      box.append(h('p', { className: 'lp-nolyr' }, `${errText(e)} `, again));
      return;
    }
    if (my !== seq) return;
    box.textContent = '';
    // Your own comment, when the song is on SoundCloud (src/sc-sync.js): at the moment playing.
    const scSong = window.ScSync && window.ScSync.isSc(now) ? now
      : r && r.source === 'soundcloud' && r.trackUrl && (r.trackUrl === now.url || (r.trackDuration && now.duration && Math.abs(r.trackDuration - now.duration) <= 3)) ? { url: r.trackUrl } : null;
    if (scSong && window.ScSync.signedIn && window.ScSync.canWrite) box.append(window.ScSync.composer(scSong, { at: () => (window.Player ? window.Player.playTime : null), done: () => setTimeout(() => load(true), 800) }));
    if (!r || r.notFound) { box.append(note(`No comments found for ${now.title || 'this song'} on YouTube or SoundCloud.`)); return; }
    if (r.disabled) { box.append(note(`None on SoundCloud, and on YouTube: ${r.message || 'comments are turned off for this video.'}`)); return; }
    // SoundCloud's moments line up only with the same recording (within a few seconds' length).
    sameTrack = r.source === 'soundcloud' && (r.trackUrl === now.url || (r.trackDuration && now.duration && Math.abs(r.trackDuration - now.duration) <= 3));
    paint(r, my);
  }

  function paint(r, my) {
    const from = r.source === 'soundcloud' ? 'SoundCloud' : 'YouTube';
    sub.textContent = r.total ? `${r.total} · ${from}` : `From ${from}`;
    if (r.sorts && r.sorts.length > 1) {
      const seg = h('div', { className: 'cm-sort', role: 'radiogroup' });
      seg.setAttribute('aria-label', 'Sort comments');
      for (const s of r.sorts) {
        const b = h('button', { type: 'button', role: 'radio', textContent: s.label });
        b.setAttribute('aria-checked', String(!!s.selected));
        b.onclick = async () => {
          if (s.selected) return;
          const me = ++seq;
          list.textContent = '';
          list.append(note('Loading comments…'));
          let p;
          try { p = await window.api.ytComments({ token: s.token }); } catch (e) { if (me === seq) { list.textContent = ''; list.append(note(errText(e))); } return; }
          if (me !== seq) return;
          box.textContent = '';
          paint({ ...p, total: p.total || r.total, sorts: (p.sorts && p.sorts.length ? p.sorts : r.sorts).map((x) => ({ ...x, selected: x.label === s.label })) }, me);
        };
        seg.append(b);
      }
      box.append(seg);
    }
    const list = h('ol', { className: 'cm-list' });
    box.append(list);
    if (!r.comments.length) { list.append(note('No comments yet.')); return; }
    fill(list, r.comments);
    more(box, list, r.next, () => my === seq);
  }

  function fill(list, comments, reply = false) { for (const c of comments) list.append(item(c, reply)); }
  // "Show more" → the next page, appended (it removes itself; the new page brings its own).
  function more(parent, list, token, live, label = 'Show more comments') {
    if (!token) return;
    const b = h('button', { type: 'button', className: 'link-btn cm-more', textContent: label });
    b.onclick = async () => {
      b.disabled = true; b.textContent = 'Loading…';
      let p;
      try { p = await window.api.ytComments({ token }); } catch (e) { b.disabled = false; b.textContent = `${errText(e)} · Try again`; return; }
      if (!live()) return;
      b.remove();
      fill(list, p.comments, list.classList.contains('cm-replies'));
      more(parent, list, p.next, live, label);
    };
    parent.append(b);
  }

  // A SoundCloud comment's moment: "at 1:23", a jump there when it's this recording.
  function at(sec) {
    if (!sameTrack) return h('span', { className: 'cm-at', textContent: `at ${clock(sec)}` });
    const b = h('button', { type: 'button', className: 'link-btn cm-at', textContent: `at ${clock(sec)}`, title: `Jump to ${clock(sec)}` });
    b.onclick = () => window.Player && window.Player.seek && window.Player.seek(sec);
    return b;
  }
  function item(c, reply) {
    const pic = c.avatar ? h('img', { className: 'cm-av', src: c.avatar, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer' }) : h('span', { className: 'cm-av' });
    const text = h('div', { className: 'cm-text', textContent: c.text });
    const body = h('div', { className: 'cm-body' },
      h('div', { className: 'cm-head' },
        c.pinned ? h('span', { className: 'cm-badge', textContent: 'Pinned' }) : null,
        h('b', { className: `cm-author${c.creator ? ' creator' : ''}`, textContent: c.author || 'Someone' }),
        h('span', { className: 'cm-time', textContent: c.time }),
        c.at != null ? at(c.at) : null),
      text);
    const li = h('li', { className: `cm-item${reply ? ' reply' : ''}` }, pic, body);
    // Long comments fold to a few lines.
    requestAnimationFrame(() => {
      if (text.scrollHeight > text.clientHeight + 2) {
        const rm = h('button', { type: 'button', className: 'link-btn cm-read', textContent: 'Read more' });
        rm.onclick = () => { const open = text.classList.toggle('open'); rm.textContent = open ? 'Show less' : 'Read more'; };
        text.after(rm);
      }
    });
    const foot = h('div', { className: 'cm-foot' },
      c.likes ? h('span', { className: 'cm-likes', title: 'Likes', textContent: `▲ ${c.likes}` }) : null,
      c.hearted ? h('span', { className: 'cm-heart', title: 'Hearted by the creator', textContent: '♥' }) : null);
    if (c.replies && c.repliesToken) {
      const rb = h('button', { type: 'button', className: 'link-btn cm-rep', textContent: `${c.replies} ${c.replies === 1 ? 'reply' : 'replies'}` });
      let shown = null;
      rb.onclick = async () => {
        if (shown) { const hide = !shown.classList.contains('hidden'); shown.classList.toggle('hidden', hide); rb.textContent = hide ? `${c.replies} ${c.replies === 1 ? 'reply' : 'replies'}` : 'Hide replies'; return; }
        rb.disabled = true; rb.textContent = 'Loading…';
        let p;
        try { p = await window.api.ytComments({ token: c.repliesToken }); } catch (e) { rb.disabled = false; rb.textContent = `${errText(e)} · Try again`; return; }
        rb.disabled = false; rb.textContent = 'Hide replies';
        const wrap = h('div', { className: 'cm-repwrap' });
        const ol = h('ol', { className: 'cm-list cm-replies' });
        wrap.append(ol);
        fill(ol, p.comments, true);
        more(wrap, ol, p.next, () => wrap.isConnected, 'Show more replies');
        shown = wrap;
        body.append(wrap);
      };
      foot.append(rb);
    }
    if (foot.childNodes.length) text.parentElement.append(foot);
    return li;
  }

  // The song changes: Comments follow (only while it's open).
  setInterval(() => { const id = (window.Player && window.Player.songId) || ''; if (sec.open && id !== shownFor) load(); }, 800);
  window.Comments = { reload: () => load(true) };
})();
