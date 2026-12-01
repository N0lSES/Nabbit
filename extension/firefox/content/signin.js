// Signing the Nabbit app in from this browser (Player → YouTube Music / SoundCloud → Sign in): on these
// sites' pages, asks the extension to check whether Nabbit is waiting for this sign-in. Nothing is
// sent unless Nabbit asked for it (and it's only ever sent to the Nabbit app on this computer).
(() => {
  if (window.top !== window) return;
  const service = /soundcloud\.com$/.test(location.hostname) ? 'soundcloud' : /spotify\.com$/.test(location.hostname) ? 'spotify' : 'youtube';
  browser.runtime.sendMessage({ type: 'signin-check', service }).catch(() => {});
})();
