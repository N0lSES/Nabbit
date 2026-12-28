// Nabbit's look: the pages that need a little more than styles.
//   Converter    four quick choices (MP4, MKV, GIF, MP3) over the preset list; they pick a preset there
//   Audio Tools  one tool at a time, picked at the top right (the fold-out list is still what's underneath)
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id), make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  // ---------- Converter ----------
  const sel = $('cv-preset'), files = $('cv-files');
  if (sel && files) {
    const QUICK = [['MP4', 'Plays anywhere', /^To Mp4$/i], ['MKV', 'Video', /^To Mkv$/i], ['GIF', 'No sound', /^To Gif$/i], ['MP3', 'Sound only', /^To Mp3$/i]];
    const row = make('div', 'vf-picks k-cards'); row.setAttribute('role', 'group'); row.setAttribute('aria-label', 'Quick choices');
    const cards = QUICK.map(([name, says, re]) => {
      const b = make('button', 'vf-pick'), s = make('span'); b.type = 'button'; s.append(make('span', '', says)); b.append(make('b', '', name), s);
      b.find = () => [...sel.options].find((o) => o.parentElement === sel && re.test(o.textContent.trim())) || [...sel.options].find((o) => re.test(o.textContent.trim()));
      b.addEventListener('click', () => { const o = b.find(); if (o) { sel.value = o.value; if (window.cvPickerShow) window.cvPickerShow(); paint(); } });
      row.append(b); return b;
    });
    const paint = () => { for (const b of cards) { const o = b.find(); b.classList.toggle('hidden', !o); b.setAttribute('aria-pressed', String(!!o && o.value === sel.value)); } row.classList.toggle('hidden', cards.every((b) => b.classList.contains('hidden'))); };
    $('cv-pk').closest('.row').before(row);
    $('cv-go').closest('.row').classList.add('cv-save');
    new MutationObserver(paint).observe($('cv-pk-val'), { childList: true, characterData: true, subtree: true });
    paint();
  }

  // ---------- Audio Tools ----------
  const box = $('ed-tools'), head = document.querySelector('#editor .hud-title');
  if (box && head && window.NabbitLook) {
    const ICON = { 'tool-keybpm': ['Key & BPM', '--i-keys'], 'tool-master': ['Mastering', '--i-knobs'], 'tool-stems': ['Split', '--i-fork'], 'tool-pitch': ['Pitch & tempo', '--i-pitch'] };
    const tools = [...box.querySelectorAll(':scope > details')], bar = make('div', 'k-tools'); bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', 'Tools');
    let last = ''; try { last = localStorage.getItem('nabbit.audioTool') || ''; } catch { /* the first */ }
    const tabs = tools.map((d) => {
      const name = d.querySelector('.ed-tool-name'), [label, icon] = ICON[d.id] || [name ? name.textContent.trim() : d.id, '--i-waves'];
      const b = make('button', '', label); b.type = 'button'; b.title = label; b.style.setProperty('--m', `var(${icon})`); b.addEventListener('click', () => { d.open = true; }); bar.append(b); return b;
    });
    head.append(bar);
    const show = (d) => { tools.forEach((t, i) => { const yes = t === d; tabs[i].setAttribute('aria-pressed', String(yes)); if (t.open !== yes) t.open = yes; }); try { localStorage.setItem('nabbit.audioTool', d.id); } catch { /* not kept */ } };
    let busy = false;
    for (const d of tools) d.addEventListener('toggle', () => { // opened from anywhere (a song's "Key & BPM", the tabs): the others close
      if (!window.NabbitLook.on || busy) return; busy = true;
      if (d.open) show(d); else if (!tools.some((t) => t.open)) show(d);
      setTimeout(() => { busy = false; }, 0);
    });
    const start = () => { if (window.NabbitLook.on) { busy = true; show(tools.find((t) => t.id === last) || tools[0]); setTimeout(() => { busy = false; }, 0); } };
    start(); window.NabbitLook.onTheme(() => { if (tools.filter((t) => t.open).length !== 1) start(); });
  }
})();
