// Game playlists (Settings → Game playlists): which of your games is running, so its playlist can
// start. Windows' process list (tasklist) is read every few seconds, plus the game Steam says is
// running (its registry), so Steam games are known by name without any setup. Pure parts here
// (tested in test/game-watch.test.js); main.js runs the commands.

// Programs that aren't games, left out of "pick a running program" (lower case).
const NOT_GAMES = new Set([
  'system', 'system idle process', 'registry', 'smss.exe', 'csrss.exe', 'wininit.exe', 'winlogon.exe', 'services.exe', 'lsass.exe',
  'svchost.exe', 'fontdrvhost.exe', 'dwm.exe', 'explorer.exe', 'sihost.exe', 'taskhostw.exe', 'ctfmon.exe', 'searchhost.exe',
  'startmenuexperiencehost.exe', 'runtimebroker.exe', 'shellexperiencehost.exe', 'textinputhost.exe', 'applicationframehost.exe',
  'systemsettings.exe', 'conhost.exe', 'cmd.exe', 'powershell.exe', 'pwsh.exe', 'windowsterminal.exe', 'openconsole.exe', 'tasklist.exe', 'reg.exe',
  'taskmgr.exe', 'securityhealthsystray.exe', 'securityhealthservice.exe', 'msmpeng.exe', 'nissrv.exe', 'audiodg.exe', 'spoolsv.exe',
  'wmiprvse.exe', 'dllhost.exe', 'smartscreen.exe', 'searchindexer.exe', 'searchprotocolhost.exe', 'searchfilterhost.exe',
  'lockapp.exe', 'widgets.exe', 'widgetservice.exe', 'phoneexperiencehost.exe', 'gamebar.exe', 'gamebarftserver.exe', 'onedrive.exe',
  'msedge.exe', 'msedgewebview2.exe', 'chrome.exe', 'firefox.exe', 'opera.exe', 'brave.exe', 'vivaldi.exe',
  'discord.exe', 'steam.exe', 'steamwebhelper.exe', 'steamservice.exe', 'epicgameslauncher.exe', 'epicwebhelper.exe',
  'eadesktop.exe', 'eabackgroundservice.exe', 'battle.net.exe', 'agent.exe', 'ubisoftconnect.exe', 'upc.exe', 'galaxyclient.exe',
  'riotclientservices.exe', 'riotclientux.exe', 'riotclientuxrender.exe', 'vgtray.exe', 'vgc.exe', 'easyanticheat.exe', 'beservice.exe',
  'nabbit.exe', 'electron.exe', 'node.exe', 'code.exe', 'spotify.exe', 'obs64.exe', 'nvcontainer.exe', 'nvidia share.exe',
  'nvidia web helper.exe', 'nvsphelper64.exe', 'radeonsoftware.exe', 'amdrsserv.exe', 'steelseriesgg.exe', 'steelseriesengine.exe',
  'signalrgb.exe', 'openrgb.exe', 'icue.exe', 'lghub.exe', 'lghub_agent.exe', 'razer synapse 3.exe', 'rzsdkservice.exe',
  'yt-dlp.exe', 'ffmpeg.exe', 'ffprobe.exe', 'deno.exe', 'nabbit-vsthost.exe', 'mpv.exe', 'notepad.exe', 'mspaint.exe',
]);

/** tasklist /fo csv /nh → [{ exe (lower case), pid, title? }]. With /v, the window title too. */
function parseTasklist(text) {
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const cells = [...line.matchAll(/"((?:[^"]|"")*)"/g)].map((m) => m[1].replace(/""/g, '"'));
    if (cells.length < 2) continue;
    const exe = cells[0].toLowerCase(), pid = Number(cells[1]) || 0;
    // /v: … ,"User","CPU time","Window title" — the title is the last cell ("N/A" for none).
    const title = cells.length >= 9 && cells[cells.length - 1] !== 'N/A' ? cells[cells.length - 1] : '';
    out.push({ exe, pid, ...(title ? { title } : {}) });
  }
  return out;
}

/** reg query … /v RunningAppID → the Steam game running (its app id), or 0. */
function parseRegDword(text, name) {
  const m = String(text || '').match(new RegExp(`${name}\\s+REG_DWORD\\s+0x([0-9a-f]+)`, 'i'));
  return m ? parseInt(m[1], 16) : 0;
}
function parseRegString(text, name) {
  const m = String(text || '').match(new RegExp(`${name}\\s+REG_SZ\\s+(.+)`, 'i'));
  return m ? m[1].trim() : '';
}

/** Running programs worth offering in "pick a running program": not Windows, launchers or tools,
 *  one each, with a window first, by name. */
function pickable(procs) {
  const seen = new Map();
  for (const p of procs || []) {
    if (!p.exe || !p.exe.endsWith('.exe') || NOT_GAMES.has(p.exe)) continue;
    const had = seen.get(p.exe);
    if (!had || (!had.title && p.title)) seen.set(p.exe, p);
  }
  return [...seen.values()].sort((a, b) => (b.title ? 1 : 0) - (a.title ? 1 : 0) || a.exe.localeCompare(b.exe));
}

// Apps from the list above you might still want to turn Performance mode on (a stream, a browser game).
const APPS_OK = new Set(['obs64.exe', 'msedge.exe', 'chrome.exe', 'firefox.exe', 'opera.exe', 'brave.exe', 'vivaldi.exe', 'discord.exe', 'spotify.exe', 'code.exe', 'steam.exe', 'mpv.exe']);
/** Running programs for Performance mode's apps: like pickable(), with those apps kept. */
function pickableApps(procs) {
  const seen = new Map();
  for (const p of procs || []) {
    if (!p.exe || !p.exe.endsWith('.exe') || (NOT_GAMES.has(p.exe) && !APPS_OK.has(p.exe))) continue;
    const had = seen.get(p.exe);
    if (!had || (!had.title && p.title)) seen.set(p.exe, p);
  }
  return [...seen.values()].sort((a, b) => (b.title ? 1 : 0) - (a.title ? 1 : 0) || a.exe.localeCompare(b.exe));
}
/** A tidy rule: { id, name, exe (lower case) or steam (app id), playlist, shuffle, onQuit, busy }. */
function cleanRule(r) {
  if (!r || typeof r !== 'object') return null;
  const exe = String(r.exe || '').trim().toLowerCase().replace(/^.*[\\/]/, '');
  const steam = Math.max(0, Math.round(Number(r.steam) || 0));
  if (!/^[^<>:"|?*]{1,120}\.exe$/.test(exe) && !steam) return null;
  return {
    id: String(r.id || `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`).slice(0, 40),
    name: String(r.name || exe.replace(/\.exe$/, '') || `Steam game ${steam}`).slice(0, 120),
    exe: /\.exe$/.test(exe) ? exe : '',
    steam,
    playlist: String(r.playlist || ''),
    shuffle: r.shuffle !== false,
    onQuit: ['pause', 'back', 'keep'].includes(r.onQuit) ? r.onQuit : 'back',
    busy: r.busy === 'keep' ? 'keep' : 'switch',
    on: r.on !== false,
  };
}

/** Which rule's game is running: { running: [exe…], steam: appId } → the first rule (in your order)
 *  that's on and matches, or null. */
function matchRule(rules, running, steam) {
  const set = new Set(running || []);
  for (const r of rules || []) {
    if (!r || r.on === false || !r.playlist) continue;
    if ((r.steam && steam && r.steam === steam) || (r.exe && set.has(r.exe))) return r;
  }
  return null;
}

// ---------- Performance mode: is a game (or an app you picked) running? ----------
// Games are found by where they're installed (the folders game stores install to), by a short list of
// well-known games, and by the apps you add yourself. Helpers in those folders (crash reporters,
// anti-cheat, launchers, installers) don't count.
const GAME_DIRS = [
  /\\steamapps\\common\\/i, /\\epic games\\/i, /\\riot games\\/i, /\\xboxgames\\/i, /\\gog galaxy\\games\\/i, /\\gog games\\/i,
  /\\ea games\\/i, /\\origin games\\/i, /\\ubisoft game launcher\\games\\/i, /\\ubisoft\\ubisoft game launcher\\games\\/i,
  /\\battle\.net\\games\\/i, /\\rockstar games\\/i, /\\itch\\apps\\/i, /\\heroic\\/i, /\\amazon games\\library\\/i,
  /^[a-z]:\\games\\/i, /\\(my )?games\\[^\\]+\\.+\.exe$/i,
];
const KNOWN_GAMES = new Set([
  'valorant-win64-shipping.exe', 'league of legends.exe', 'fortniteclient-win64-shipping.exe', 'cs2.exe', 'csgo.exe', 'dota2.exe', 'r5apex.exe',
  'r5apex_dx12.exe', 'overwatch.exe', 'gta5.exe', 'gta5_enhanced.exe', 'rdr2.exe', 'rocketleague.exe', 'minecraft.windows.exe', 'robloxplayerbeta.exe',
  'eldenring.exe', 'cod.exe', 'cod24-cod.exe', 'destiny2.exe', 'wow.exe', 'diablo iv.exe', 'hearthstone.exe', 'rainbowsix.exe', 'rainbowsix_vulkan.exe',
  'pubg-win64-shipping.exe', 'tslgame.exe', 'eft.exe', 'escapefromtarkov.exe', 'cyberpunk2077.exe', 'witcher3.exe', 'baldurs gate 3.exe', 'bg3.exe', 'bg3_dx11.exe',
  'marvelrivals-win64-shipping.exe', 'deadlock.exe', 'helldivers2.exe', 'palworld-win64-shipping.exe', 'osu!.exe', 'genshinimpact.exe', 'starrail.exe', 'zenlesszonezero.exe',
]);
const NOT_GAME_PARTS = /crash|report|launcher|anticheat|anti-cheat|easyanticheat|battleye|beservice|setup|install|update|redist|vcredist|dxsetup|webhelper|helper|overlay|uninst|unitycrashhandler/i;
/** A program at this path (and name) a game? → true / false. */
function isGame(exe, file) {
  const e = String(exe || '').toLowerCase();
  if (!e.endsWith('.exe') || NOT_GAMES.has(e)) return false;
  if (KNOWN_GAMES.has(e)) return true;
  if (NOT_GAME_PARTS.test(e)) return false;
  return !!file && GAME_DIRS.some((r) => r.test(String(file)));
}
/** What should turn Performance mode on: procs [{ exe, path? }], apps (exe names you added), ignore
 *  (exe names you said aren't games) → { exe, why: 'app' | 'game' } or null. Your apps first. */
function perfHit(procs, apps = [], ignore = []) {
  const no = new Set(ignore.map((x) => String(x).toLowerCase()));
  const mine = new Set(apps.map((x) => String(x).toLowerCase()));
  for (const p of procs || []) if (mine.has(p.exe) && !no.has(p.exe)) return { exe: p.exe, why: 'app' };
  for (const p of procs || []) if (!no.has(p.exe) && isGame(p.exe, p.path)) return { exe: p.exe, why: 'game' };
  return null;
}
/** "eldenring.exe" → "eldenring"; "FortniteClient-Win64-Shipping.exe" → "FortniteClient" (for the note). */
const prettyExe = (exe) => String(exe || '').replace(/\.exe$/i, '').replace(/[-_](win64|win32|x64|shipping|dx1[12]|vulkan)\b.*$/i, '') || String(exe || '');
/** Get-Process Name,Path as CSV → Map(exe → path). */
function parseProcPaths(csv) {
  const out = new Map();
  for (const line of String(csv || '').split(/\r?\n/).slice(1)) {
    const cells = [...line.matchAll(/"((?:[^"]|"")*)"/g)].map((m) => m[1].replace(/""/g, '"'));
    if (cells.length >= 2 && cells[0] && cells[1]) out.set(`${cells[0].toLowerCase()}.exe`, cells[1]);
  }
  return out;
}

module.exports = { pickableApps, NOT_GAMES, parseTasklist, parseRegDword, parseRegString, pickable, cleanRule, matchRule, isGame, perfHit, prettyExe, parseProcPaths, KNOWN_GAMES };
