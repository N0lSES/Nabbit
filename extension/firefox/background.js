// Right-click menu and keyboard shortcuts: send a page or link to Nabbit.
const MENU = [
  { id: 'nabbit-video', title: 'Open in Video Downloader', mode: 'video' },
  { id: 'nabbit-music', title: 'Open in Music Downloader', mode: 'music' },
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

// Returns { ok } or { error } (for the buttons on YouTube / SoundCloud pages).
async function sendTo(url, mode, { canAsk = true } = {}) {
  const fail = (error) => { notify(error); return { ok: false, error: error.length > 40 ? 'Couldn’t send' : error }; };
  if (!sendable(url)) return fail('Only web links (http or https) can be sent to Nabbit.');
  // Access to the app's local address: asked for from a menu click or shortcut; page buttons can't ask.
  if (!(await browser.permissions.contains(ORIGINS)) && !(canAsk && (await browser.permissions.request(ORIGINS)))) {
    return fail('Nabbit needs permission to reach the app. Click the Nabbit toolbar button and choose Allow.');
  }
  try {
    await nabbitOpen(url, mode);
    return { ok: true };
  } catch (e) {
    if (e.kind === 'unpaired') return fail('Not connected yet. Click the Nabbit toolbar button and choose Connect.');
    if (e.kind === 'offline') { notify(e.message); return { ok: false, error: 'Nabbit isn’t running' }; }
    return fail(e.message);
  }
}

browser.contextMenus.onClicked.addListener((info, tab) => {
  const m = MENU.find((x) => x.id === info.menuItemId);
  if (!m) return;
  // A link you right-clicked, else the video / audio's own address, else the page.
  const media = sendable(info.srcUrl) ? info.srcUrl : null;
  sendTo(info.linkUrl || media || info.pageUrl || (tab && tab.url), m.mode);
});

browser.commands.onCommand.addListener(async (command, tab) => {
  const mode = command === 'send-music' ? 'music' : command === 'send-video' ? 'video' : null;
  if (!mode) return;
  const t = tab || (await browser.tabs.query({ active: true, currentWindow: true }))[0];
  sendTo(t && t.url, mode);
});

// Pairing runs here, not in the popup: the popup closes as soon as Nabbit's window takes focus
// to ask for permission, which would drop the request.
let pairing = null;
browser.runtime.onMessage.addListener((msg, sender) => {
  // A download button on a YouTube / SoundCloud page.
  if (msg && msg.type === 'send' && sender.tab && (msg.mode === 'video' || msg.mode === 'music')) {
    return sendTo(String(msg.url || ''), msg.mode, { canAsk: false });
  }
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
  if (!msg || msg.type !== 'pair' || sender.tab || !/^[A-Z0-9]{6}$/.test(msg.code || '')) return undefined;
  if (!pairing) {
    pairing = nabbitPair(msg.code)
      .then(() => { notify('Connected. You can now send pages and links to Nabbit.'); return { ok: true }; })
      .catch((e) => { if (e.kind !== 'offline') notify(e.message); return { ok: false, error: e.message }; })
      .finally(() => { pairing = null; });
  }
  return pairing;
});
