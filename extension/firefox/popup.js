const $ = (id) => document.getElementById(id);
// Light or dark to match the app (last known theme first, then the app's answer).
const applyTheme = (t) => document.documentElement.classList.toggle('light', t === 'light');
browser.storage.local.get('theme').then((t) => applyTheme(t.theme)).catch(() => {});
const VIEWS = ['v-loading', 'v-perm', 'v-offline', 'v-pair', 'v-ready'];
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
    showReady();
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
}

$('perm').onclick = async () => {
  // Must be asked for straight from the click.
  if (await browser.permissions.request(ORIGINS)) refresh();
  else message('Without this permission the extension can’t reach the app.');
};
$('retry').onclick = refresh;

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
    await nabbitOpen(tab.url, mode);
    window.close();
  } catch (e) {
    if (e.kind === 'unpaired') { await browser.storage.local.remove('token'); view('v-pair', 'wait'); }
    if (e.kind === 'offline') view('v-offline', 'off');
    message(e.message);
  }
}
$('send-video').onclick = () => send('video');
$('send-music').onclick = () => send('music');

$('unpair').onclick = async () => {
  await nabbitUnpair();
  view('v-pair', 'wait');
  message('Disconnected.', 'ok');
};

browser.tabs.query({ active: true, currentWindow: true }).then(([t]) => { tab = t || null; refresh(); });
