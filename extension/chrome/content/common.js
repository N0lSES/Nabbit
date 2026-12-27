// Shared by the page buttons: send a link to Nabbit through the background script (pages can't
// reach the app themselves) and show how it went on the button.
const NABBIT_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M12 4v11m-4.5-4.5L12 15l4.5-4.5M6 19h12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

async function nabbitSend(button, url, mode, title = '') {
  if (button.dataset.busy) return;
  button.dataset.busy = '1';
  const label = button.querySelector('.nabbit-label');
  const before = label ? label.textContent : null;
  const show = (text, state) => {
    button.dataset.state = state || '';
    if (label) label.textContent = text;
    button.title = state === 'err' ? text : button.dataset.title;
  };
  try {
    const res = await browser.runtime.sendMessage({ type: 'send', url, mode, title });
    if (res && res.ok) show('Sent', 'ok');
    else show((res && res.error) || 'Couldn’t reach Nabbit', 'err');
  } catch (e) {
    show('Couldn’t reach Nabbit', 'err');
  }
  setTimeout(() => { show(before, ''); delete button.dataset.busy; }, 2500);
}

// Calls fn now and whenever the page changes (both sites are single-page apps that re-render), at most four
// times a second: a page that's playing something changes all the time.
function nabbitWatch(fn) {
  let queued = false;
  let last = 0;
  const run = () => { queued = false; last = performance.now(); try { fn(); } catch (e) { console.warn('Nabbit:', e); } };
  new MutationObserver(() => { if (!queued) { queued = true; setTimeout(run, Math.max(16, 250 - (performance.now() - last))); } })
    .observe(document.documentElement, { childList: true, subtree: true });
  run();
}
