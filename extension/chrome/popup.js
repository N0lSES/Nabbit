const $ = (id) => document.getElementById(id);
// Light or dark to match the app (last known theme first, then the app's answer).
const applyTheme = (t) => { document.documentElement.classList.toggle('light', t === 'light'); draw(); };
// The main buttons are drawn at their size (content/look.js): when they show, change size, or the theme does.
const draw = () => document.querySelectorAll('button.primary').forEach(nabbitButton);
const sizes = new ResizeObserver(draw);
const watchButtons = () => document.querySelectorAll('button.primary').forEach((b) => sizes.observe(b));
watchButtons(); new MutationObserver(watchButtons).observe(document.body, { childList: true, subtree: true });
browser.storage.local.get(['theme']).then((t) => applyTheme(t.theme)).catch(() => {});
const VIEWS = ['v-loading', 'v-perm', 'v-offline', 'v-pair', 'v-ready', 'v-signin'];
let tab = null;

function view(id, dot) {
  for (const v of VIEWS) $(v).hidden = v !== id;
  $('dot').className = `dot ${dot || ''}`;
  $('dot').title = { ok: 'Connected', off: 'Not running', wait: 'Not connected' }[dot] || '';
  $('state').textContent = { ok: 'Linked', off: 'Offline', wait: 'Not linked' }[dot] || 'Link';
}
function message(text, kind = 'err') {
  $('msg').hidden = !text;
  $('msg').textContent = text || '';
  $('msg').className = `msg ${kind}`;
}

async function refresh() {
  message('');
  view('v-loading');
  if (!(await browser.permissions.contains(ORIGINS))) return view('v-perm', 'wait');
  try {
    const st = await nabbitStatus();
    applyTheme(st.theme);
    browser.storage.local.set({ theme: st.theme }).catch(() => {});
    if (!st.paired) return view('v-pair', 'wait');
    const wants = (st.wants || []).filter((w) => SIGNIN[w]);
    if (wants.length) return showSignin(wants);
    showReady();
    // A newer version out than this one.
    const upd = newerThanMe(st.extLatest);
    $('upd-row').hidden = !upd;
    if (upd) $('upd-text').textContent = `Version ${st.extLatest} is out (you have ${browser.runtime.getManifest().version}).`;
  } catch (e) {
    view('v-offline', 'off');
    if (e.kind !== 'offline') message(e.message);
  }
}

function showReady() {
  view('v-ready', 'ok');
  const ok = tab && sendable(tab.url);
  $('page-title').textContent = (tab && tab.title) || 'This page';
  $('page-url').textContent = ok ? tab.url : 'This page has no web link to send.';
  $('send-video').disabled = !ok;
  $('send-music').disabled = !ok;
  $('more').hidden = true;
  if (ok) nabbitOptions().then((o) => {
    const can = (x) => (o.can || []).includes(x), host = new URL(tab.url).hostname, u = tab.url;
    const song = /(^|\.)(youtube\.com|youtu\.be|soundcloud\.com|spotify\.com|bandcamp\.com)$|^music\.apple\.com$/i.test(host);
    $('do-play').hidden = !(song && can('play'));
    $('do-queue').hidden = !(song && can('queue'));
    $('do-later').hidden = !/^https:\/\/(www\.|m\.)?youtube\.com\/(watch|shorts)/i.test(u);
    $('do-convert').hidden = !(convertible(u) && can('convert'));
    $('more').hidden = [...$('more').children].every((b) => b.hidden);
  }).catch(() => {});
}

// Nabbit is waiting to be signed in (Player → Sign in → in your browser).
function showSignin(wants) {
  view('v-signin', 'ok');
  $('signin-text').textContent = `Nabbit is waiting to be signed in to ${wants.map((w) => SIGNIN[w].name).join(' and ')}.`;
  const box = $('signin-buttons');
  box.textContent = '';
  for (const w of wants) {
    const b = document.createElement('button');
    if (!$('signin-buttons').children.length) b.className = 'primary'; // (one main button)
    b.textContent = `Sign Nabbit in to ${SIGNIN[w].name}`;
    b.onclick = async () => {
      message('');
      // Access to that site's sign-in: asked for straight from the click, before anything else is
      // awaited (Firefox only lets an extension ask from the click itself; already allowed: no question).
      // If this window closes while Firefox asks, the extension carries on by itself once you allow it.
      let allowed = false;
      try { allowed = await browser.permissions.request({ origins: SIGNIN[w].origins }); } catch (e) { message(`Couldn’t ask your browser: ${e.message}`); return; }
      if (!allowed) { message('Without this permission Nabbit can’t be signed in from here.'); return; }
      b.disabled = true;
      let res = null;
      try { res = await browser.runtime.sendMessage({ type: 'signin-now', service: w }); } catch (e) { res = { ok: false, error: e.message }; }
      b.disabled = false;
      if (res && res.ok) { message(`Signed in to ${SIGNIN[w].name}.`, 'ok'); b.disabled = true; return; }
      // Not signed in to it in this browser yet: its page, to sign in there (picked up from there).
      if (res && res.signIn) {
        browser.tabs.create({ url: SIGNIN[w].page });
        message(`Sign in to ${SIGNIN[w].name} in the tab that opened: Nabbit picks it up by itself.`, 'ok');
        return;
      }
      message((res && res.error) || 'Couldn’t sign in.');
    };
    box.append(b);
  }
  const other = document.createElement('button');
  other.className = 'link';
  other.textContent = 'Send this page instead';
  other.onclick = showReady;
  box.append(other);
}

$('perm').onclick = async () => {
  // Must be asked for straight from the click. YouTube's, SoundCloud's and Spotify's too, in the same question,
  // so signing Nabbit in to them later needs no more allowing (only those sites' sign-in, and only
  // when Nabbit asks for it).
  if (await browser.permissions.request({ origins: [...ORIGINS.origins, ...SIGNIN.youtube.origins, ...SIGNIN.soundcloud.origins, ...SIGNIN.spotify.origins] })) refresh();
  else message('Without this permission the extension can’t reach the app.');
};
$('retry').onclick = refresh;
// (Chrome: an unpacked extension updates from its folder: Nabbit's new files, then Reload on the extensions page.)
$('upd-go').onclick = () => { browser.tabs.create({ url: `chrome://extensions/?id=${browser.runtime.id}` }); window.close(); };

$('pair').onclick = async () => {
  const code = pairingCode();
  $('code').textContent = code;
  $('pairing').hidden = false;
  $('pair').disabled = true;
  message('');
  // The background script asks Nabbit; this popup may close while you answer there.
  const res = await browser.runtime.sendMessage({ type: 'pair', code });
  $('pairing').hidden = true;
  $('pair').disabled = false;
  if (res && res.ok) { showReady(); message('Connected to Nabbit.', 'ok'); } else message((res && res.error) || 'Couldn’t connect.');
};

async function send(mode) {
  message('');
  try {
    if (mode === 'later') await nabbitDownload(tab.url, 'later', {}, String(tab.title || '').slice(0, 150));
    else await nabbitOpen(tab.url, mode, tab.title);
    window.close();
  } catch (e) {
    if (e.kind === 'unpaired') { await browser.storage.local.remove('token'); view('v-pair', 'wait'); }
    if (e.kind === 'offline') view('v-offline', 'off');
    message(e.message);
  }
}
$('send-video').onclick = () => send('video');
$('send-music').onclick = () => send('music');
for (const m of ['play', 'queue', 'later', 'convert']) $(`do-${m}`).onclick = () => send(m);

$('unpair').onclick = async () => {
  await nabbitUnpair();
  view('v-pair', 'wait');
  message('Disconnected.', 'ok');
};

browser.tabs.query({ active: true, currentWindow: true }).then(([t]) => { tab = t || null; refresh(); });
