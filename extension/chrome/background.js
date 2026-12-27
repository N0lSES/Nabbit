// Right-click menu and keyboard shortcuts: send a page or link to Nabbit.
const MENU = [
  { id: 'nabbit-video', title: 'Open in Video Downloader', mode: 'video' },
  { id: 'nabbit-music', title: 'Open in Music Downloader', mode: 'music' },
  { id: 'nabbit-play', title: 'Play in Nabbit', mode: 'play' },
  { id: 'nabbit-queue', title: 'Add to Nabbit’s queue', mode: 'queue' },
  { id: 'nabbit-later', title: 'Watch later in Nabbit', mode: 'later' },
  { id: 'nabbit-convert', title: 'Convert this playlist', mode: 'convert' },
];

browser.runtime.onInstalled.addListener(() => {
  browser.contextMenus.removeAll().then(() => {
    browser.contextMenus.create({ id: 'nabbit', title: 'Nabbit', contexts: ['page', 'link', 'video', 'audio'] });
    for (const m of MENU) {
      browser.contextMenus.create({ id: m.id, parentId: 'nabbit', title: m.title, contexts: ['page', 'link', 'video', 'audio'] });
    }
  });
});

function notify(message) {
  browser.notifications.create({ type: 'basic', iconUrl: 'icons/icon-96.png', title: 'Nabbit', message });
}

// Access to the app's local address. From a menu click or shortcut it's asked for (already given: no question),
// and before anything else is waited for: Firefox only lets an extension ask straight from the click. Page
// buttons can't ask.
async function mayReach(canAsk) {
  if (!canAsk) return browser.permissions.contains(ORIGINS);
  try { return await browser.permissions.request(ORIGINS); } catch { return browser.permissions.contains(ORIGINS); }
}
// Hands a link over with act(). Returns { ok } or { error } (for the buttons on YouTube / SoundCloud pages).
async function hand(url, canAsk, act) {
  const fail = (error) => { notify(error); return { ok: false, error: error.length > 40 ? 'Couldn’t send' : error }; };
  if (!sendable(url)) return fail('Only web links (http or https) can be sent to Nabbit.');
  if (!(await mayReach(canAsk))) return fail('Nabbit needs permission to reach the app. Click the Nabbit toolbar button and choose Allow.');
  try {
    await act();
    if (!pollTimer) signinPoll(); // (it's open after all)
    return { ok: true };
  } catch (e) {
    if (e.kind === 'unpaired') return fail('Not connected yet. Click the Nabbit toolbar button and choose Connect.');
    if (e.kind === 'offline') { notify(e.message); return { ok: false, error: 'Nabbit isn’t running' }; }
    return fail(e.message);
  }
}
const sendTo = (url, mode, { canAsk = true, title = '' } = {}) => hand(url, canAsk, async () => {
  // (an older Nabbit would open the Video Downloader for these)
  if (['play', 'queue', 'convert'].includes(mode) && !((await nabbitOptions()).can || []).includes(mode)) throw new NabbitError('other', 'That needs the newest Nabbit. Update it in Settings.');
  return nabbitOpen(url, mode, title);
});
// Watch later: downloaded straight into the app's Video section (no format to pick).
const sendLater = (url, title, { canAsk = true } = {}) => hand(url, canAsk, () => nabbitDownload(url, 'later', {}, String(title || '').slice(0, 150)));

browser.contextMenus.onClicked.addListener((info, tab) => {
  const m = MENU.find((x) => x.id === info.menuItemId);
  if (!m) return;
  // A link you right-clicked, else the video / audio's own address, else the page.
  const media = sendable(info.srcUrl) ? info.srcUrl : null;
  const url = info.linkUrl || media || info.pageUrl || (tab && tab.url);
  if (m.mode === 'later') sendLater(url, info.linkUrl ? info.linkText || '' : (tab && tab.title) || '');
  else sendTo(url, m.mode, { title: info.linkUrl ? info.linkText || '' : (tab && tab.title) || '' });
});

browser.commands.onCommand.addListener(async (command, tab) => {
  const mode = command === 'send-music' ? 'music' : command === 'send-video' ? 'video' : null;
  if (!mode) return;
  const t = tab || (await browser.tabs.query({ active: true, currentWindow: true }))[0];
  sendTo(t && t.url, mode);
});

// Signing Nabbit in: when Nabbit is waiting for a service's sign-in, and you're signed in to it here,
// your sign-in is handed to the app (at once, or as soon as you've signed in on the site).
const told = new Set(); // services we've asked you to allow (once each)
async function signinWanted(service) {
  try { const st = await nabbitStatus(); return !!(st.paired && (st.wants || []).includes(service)); } catch { return false; }
}
const trying = new Map(); // service → the sign-in being handed over (one at a time)
function trySignin(service, o) {
  if (!trying.has(service)) trying.set(service, trySigninNow(service, o).finally(() => trying.delete(service)));
  return trying.get(service);
}
async function trySigninNow(service, { ask = false } = {}) {
  const s = SIGNIN[service];
  if (!s || !(await signinWanted(service))) return { ok: false, error: 'Nabbit isn’t waiting for a sign-in.' };
  if (!(await browser.permissions.contains({ origins: s.origins }))) {
    if (!ask || !(await browser.permissions.request({ origins: s.origins }))) {
      // Said once per wait, not on every page that loads.
      if (!told.has(service)) { told.add(service); notify(`One step left: click the Nabbit toolbar button, then “Sign Nabbit in to ${s.name}”, and allow it.`); }
      return { ok: false, error: 'needs-permission' };
    }
  }
  const cookies = await signinCookies(service);
  if (!s.ready(cookies)) return { ok: false, signIn: true, error: `Sign in to ${s.name} on this page; Nabbit will pick it up.` };
  try {
    await nabbitSession(service, cookies);
    told.delete(service);
    notify(`Nabbit is signed in to ${s.name}.`);
    return { ok: true };
  } catch (e) {
    const msg = e.kind === 'offline' ? 'Couldn’t hand the sign-in to Nabbit. Is it still open?' : e.message;
    notify(msg);
    return { ok: false, error: msg };
  }
}
// You signing in on the site (its sign-in cookie arriving): handed over, if Nabbit is waiting for it.
// Listened for here at the top (not only while waiting), so it also wakes the extension's background
// after the browser has put it to sleep.
const SIGNIN_COOKIE = /^(oauth_token|SAPISID|__Secure-3PAPISID|sp_dc)$/;
const cookieSoon = new Map();
browser.cookies.onChanged.addListener((ch) => {
  if (ch.removed || !SIGNIN_COOKIE.test(ch.cookie.name)) return;
  const domain = String(ch.cookie.domain || '').replace(/^\./, '');
  for (const [service, s] of Object.entries(SIGNIN)) {
    if (!domain.endsWith(s.domain)) continue;
    clearTimeout(cookieSoon.get(service));
    cookieSoon.set(service, setTimeout(() => { cookieSoon.delete(service); trySignin(service).catch(() => {}); }, 1500));
  }
});
// Access to a site's sign-in just given (the popup's button, or the first Allow): carry on with that
// sign-in here. The popup usually closes when Firefox asks, so it can't finish it itself.
browser.permissions.onAdded.addListener((p) => {
  const got = (p && p.origins) || [];
  for (const [service, s] of Object.entries(SIGNIN)) if (s.origins.some((o) => got.includes(o))) trySignin(service).catch(() => {});
});
// The app is waiting for a sign-in we can give at once (site access given, signed in here): give it,
// without waiting for its page to load. Checked every few seconds while Nabbit is open and connected; while it
// isn't, only when the alarm goes (twice a minute), so the extension can sleep.
let pollTimer = 0, polling = false, pollAgain = false;
const pollOften = (on) => { if (on && !pollTimer) pollTimer = setInterval(signinPoll, 4000); else if (!on && pollTimer) { clearInterval(pollTimer); pollTimer = 0; } };
async function signinPoll(now) {
  if (polling) { if (now === true) pollAgain = true; return; }
  polling = true;
  let there = false;
  try {
    if (!(await browser.permissions.contains(ORIGINS)) || !(await getToken())) return;
    const st = await nabbitStatus();
    there = !!st.paired;
    for (const service of (st.wants || []).filter((w) => SIGNIN[w])) {
      if (await browser.permissions.contains({ origins: SIGNIN[service].origins })) await trySignin(service);
    }
    if (st.paired && st.scJobs) runScJobs().catch(() => {});
  } catch { /* Nabbit not running */ } finally { polling = false; pollOften(there); if (pollAgain) { pollAgain = false; signinPoll(); } }
}
// Firefox puts the background to sleep when it's idle (and the timer above with it): an alarm wakes it
// every half minute to check (and starting Firefox does too).
if (browser.alarms) {
  browser.alarms.create('nabbit-check', { periodInMinutes: 0.5 });
  browser.alarms.onAlarm.addListener((a) => { if (a.name === 'nabbit-check') signinPoll(); });
}
browser.runtime.onStartup.addListener(() => { signinPoll(); });
browser.storage.onChanged.addListener((ch) => { if (ch.token && ch.token.newValue) signinPoll(true); }); // (just connected)
signinPoll();

// ---------- SoundCloud: your like / repost / comment from Nabbit ----------
// Done on soundcloud.com in this browser (content/sc-actions.js), where you're signed in: in a SoundCloud
// tab you have open, else one opened in the background (not switched to) and closed again after.
// Only the actions you pressed in Nabbit; SoundCloud's own check, if it asks, is shown to you there.
let scRunning = null, scOwnTab = null, scCloseTimer = 0, scToldAllow = false;
function runScJobs() {
  if (!scRunning) scRunning = runScJobsNow().finally(() => { scRunning = null; });
  return scRunning;
}
const scWait = (ms) => new Promise((r) => setTimeout(r, ms));
async function scTab() {
  clearTimeout(scCloseTimer);
  if (scOwnTab != null) { try { const t = await browser.tabs.get(scOwnTab); if (t && !t.discarded) return t.id; } catch { scOwnTab = null; } }
  const open = (await browser.tabs.query({ url: ['https://soundcloud.com/*'] }).catch(() => [])).filter((t) => !t.discarded && !t.incognito);
  if (open.length) return (open.find((t) => t.status === 'complete') || open[0]).id;
  const t = await browser.tabs.create({ url: 'https://soundcloud.com/discover', active: false });
  scOwnTab = t.id;
  for (let i = 0; i < 40; i++) { await scWait(500); try { if ((await browser.tabs.get(t.id)).status === 'complete') break; } catch { break; } }
  return t.id;
}
async function scAsk(tabId, job) {
  let last = null;
  for (let i = 0; i < 12; i++) { // (its script may still be loading)
    try { const r = await browser.tabs.sendMessage(tabId, { type: 'nabbit-sc-act', job }); if (r) return r; } catch (e) { last = e; }
    await scWait(800);
  }
  return { status: 0, error: `Couldn’t reach the SoundCloud tab${last ? ` (${last.message})` : ''}.` };
}
async function runScJobsNow() {
  if (!(await browser.permissions.contains({ origins: SIGNIN.soundcloud.origins }))) {
    const { jobs } = await nabbitScTake();
    for (const j of jobs || []) await nabbitScDone(j.id, { status: 0, error: 'Let the Nabbit extension use SoundCloud: click its toolbar button → Sign Nabbit in to SoundCloud, and allow it.' }).catch(() => {});
    if (!scToldAllow) { scToldAllow = true; notify('To like, repost and comment from Nabbit: click the Nabbit toolbar button → Sign Nabbit in to SoundCloud, and allow it.'); }
    return;
  }
  for (let round = 0; round < 5; round++) {
    const { jobs } = await nabbitScTake();
    if (!jobs || !jobs.length) break;
    const tabId = await scTab();
    for (const job of jobs) {
      const r = await scAsk(tabId, job);
      // SoundCloud's check: shown to you in that tab (and the tab is left open for it).
      if (/captcha-delivery|datadome/i.test(r.text || '')) {
        try { const t = await browser.tabs.update(tabId, { active: true }); if (t && t.windowId != null) await browser.windows.update(t.windowId, { focused: true }); } catch { /* left as is */ }
        if (scOwnTab === tabId) scOwnTab = null;
        notify('SoundCloud wants a quick check in your browser. Do it there, then try again in Nabbit.');
      }
      await nabbitScDone(job.id, r).catch(() => {});
    }
  }
  // The tab opened for this: closed after a minute without more to do.
  if (scOwnTab != null) { const id = scOwnTab; scCloseTimer = setTimeout(() => { if (scOwnTab === id) { scOwnTab = null; browser.tabs.remove(id).catch(() => {}); } }, 60000); }
}

// Pairing runs here, not in the popup: the popup closes as soon as Nabbit's window takes focus
// to ask for permission, which would drop the request.
let pairing = null;
browser.runtime.onMessage.addListener((msg, sender) => {
  // A download button on a YouTube / SoundCloud page.
  if (msg && msg.type === 'send' && sender.tab && ['video', 'music', 'play', 'queue'].includes(msg.mode)) {
    return sendTo(String(msg.url || ''), msg.mode, { canAsk: false, title: String(msg.title || '') });
  }
  // The Watch later button on a YouTube page.
  if (msg && msg.type === 'later' && sender.tab) return sendLater(String(msg.url || ''), String(msg.title || ''), { canAsk: false });
  // The download menu on those pages: its choices, and starting a download.
  if (msg && sender.tab && (msg.type === 'options' || msg.type === 'download')) {
    return (async () => {
      if (!(await browser.permissions.contains(ORIGINS))) return { ok: false, error: 'Click the Nabbit toolbar button and choose Allow first.' };
      try {
        if (msg.type === 'options') return { ok: true, options: await nabbitOptions() };
        if (!sendable(msg.url) || !['video', 'music'].includes(msg.mode)) return { ok: false, error: 'Can’t download this page.' };
        await nabbitDownload(msg.url, msg.mode, msg.options || {}, String(msg.title || '').slice(0, 150));
        return { ok: true };
      } catch (e) {
        if (e.kind === 'unpaired') return { ok: false, error: 'Not connected. Click the Nabbit toolbar button and choose Connect.' };
        if (e.kind === 'offline') return { ok: false, error: 'Nabbit isn’t running. Open the app and try again.' };
        return { ok: false, error: e.message };
      }
    })();
  }
  // A YouTube / SoundCloud page loaded: is Nabbit waiting for this sign-in? (The popup's button asks too.)
  if (msg && msg.type === 'signin-check' && SIGNIN[msg.service]) return trySignin(msg.service, { ask: false });
  if (msg && msg.type === 'signin-now' && !sender.tab && SIGNIN[msg.service]) return trySignin(msg.service, { ask: false });
  if (!msg || msg.type !== 'pair' || sender.tab || !/^[A-Z0-9]{6}$/.test(msg.code || '')) return undefined;
  if (!pairing) {
    pairing = nabbitPair(msg.code)
      .then(() => { notify('Connected. You can now send pages and links to Nabbit.'); return { ok: true }; })
      .catch((e) => { if (e.kind !== 'offline') notify(e.message); return { ok: false, error: e.message }; })
      .finally(() => { pairing = null; });
  }
  return pairing;
});


// ---------- Updates ----------
// An update Firefox has downloaded: applied straight away (otherwise it waits for Firefox to restart).
browser.runtime.onUpdateAvailable.addListener(() => { browser.runtime.reload(); });
// Asked for when the extension starts and every 6 hours (where Firefox lets extensions ask; it checks
// by itself anyway). Nabbit knowing of a newer one than Firefox has installed: said once.
async function checkUpdate() {
  if (typeof browser.runtime.requestUpdateCheck === 'function') { try { await browser.runtime.requestUpdateCheck(); } catch { /* not now */ } }
  try {
    const st = await nabbitStatus();
    if (st.paired && newerThanMe(st.extLatest)) {
      const { toldUpdate } = await browser.storage.local.get('toldUpdate');
      if (toldUpdate !== st.extLatest) {
        browser.storage.local.set({ toldUpdate: st.extLatest });
        notify(`Nabbit extension ${st.extLatest} is out. Click the Nabbit toolbar button → Update, then Reload.`);
      }
    }
  } catch { /* Nabbit not running */ }
}
setTimeout(checkUpdate, 60000);
setInterval(checkUpdate, 6 * 3600000);
