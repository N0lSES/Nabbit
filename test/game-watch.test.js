const test = require('node:test');
const assert = require('node:assert');
const G = require('../lib/system/game-watch');

test('game watch: tasklist and the registry read', () => {
  const csv = '"System Idle Process","0","Services","0","8 K"\r\n"eldenring.exe","4321","Console","1","2,100,000 K"\r\n"svchost.exe","900","Services","0","10 K"\r\n';
  assert.deepEqual(G.parseTasklist(csv).map((p) => p.exe), ['system idle process', 'eldenring.exe', 'svchost.exe']);
  const v = '"eldenring.exe","4321","Console","1","2,100,000 K","Running","PC\\\\me","0:10:00","ELDEN RING™"\r\n"svchost.exe","900","Services","0","10 K","Unknown","N/A","0:00:01","N/A"';
  const got = G.parseTasklist(v);
  assert.equal(got[0].title, 'ELDEN RING™'); assert.equal(got[1].title, undefined);
  assert.deepEqual(G.pickable(got).map((p) => p.exe), ['eldenring.exe']);
  assert.equal(G.parseRegDword('\r\nHKEY_CURRENT_USER\\Software\\Valve\\Steam\r\n    RunningAppID    REG_DWORD    0x130ae4\r\n', 'RunningAppID'), 1247972);
  assert.equal(G.parseRegDword('', 'RunningAppID'), 0);
  assert.equal(G.parseRegString('    Name    REG_SZ    ELDEN RING\r\n', 'Name'), 'ELDEN RING');
});

test('game watch: rules', () => {
  assert.equal(G.cleanRule({ exe: 'C:\\Games\\Elden Ring\\eldenring.EXE' }).exe, 'eldenring.exe');
  assert.equal(G.cleanRule({ exe: 'notaprogram' }), null);
  const r = G.cleanRule({ steam: 1245620, name: 'ELDEN RING', playlist: 'p1', onQuit: 'nope' });
  assert.equal(r.onQuit, 'back'); assert.equal(r.shuffle, true); assert.equal(r.busy, 'switch');
  const rules = [G.cleanRule({ exe: 'a.exe', playlist: '' }), G.cleanRule({ exe: 'b.exe', playlist: 'p2', on: false }), G.cleanRule({ exe: 'c.exe', playlist: 'p3' }), r];
  assert.equal(G.matchRule(rules, ['a.exe', 'b.exe'], 0), null); // no playlist / off
  assert.equal(G.matchRule(rules, ['c.exe'], 0).playlist, 'p3');
  assert.equal(G.matchRule(rules, [], 1245620).name, 'ELDEN RING');
});

test('game watch: Performance mode finds games and your apps', () => {
  assert.equal(G.isGame('eldenring.exe', 'D:\\SteamLibrary\\steamapps\\common\\ELDEN RING\\Game\\eldenring.exe'), true);
  assert.equal(G.isGame('foo.exe', 'C:\\Program Files\\Epic Games\\Foo\\Binaries\\foo.exe'), true);
  assert.equal(G.isGame('crashreportclient.exe', 'C:\\Program Files\\Epic Games\\Foo\\crashreportclient.exe'), false);
  assert.equal(G.isGame('easyanticheat_eos.exe', 'D:\\steamapps\\common\\x\\easyanticheat_eos.exe'), false);
  assert.equal(G.isGame('valorant-win64-shipping.exe', ''), true);
  assert.equal(G.isGame('notepad.exe', 'C:\\Windows\\notepad.exe'), false);
  assert.equal(G.isGame('word.exe', 'C:\\Program Files\\Microsoft Office\\word.exe'), false);
  assert.equal(G.isGame('steam.exe', 'C:\\Program Files (x86)\\Steam\\steam.exe'), false);
  const procs = [{ exe: 'obs64.exe' }, { exe: 'cs2.exe' }, { exe: 'blender.exe', path: 'C:\\Program Files\\Blender\\blender.exe' }];
  assert.deepEqual(G.perfHit(procs), { exe: 'cs2.exe', why: 'game' });
  assert.deepEqual(G.perfHit(procs, ['Blender.exe']), { exe: 'blender.exe', why: 'app' });
  assert.equal(G.perfHit(procs, [], ['cs2.exe']), null);
  assert.equal(G.prettyExe('FortniteClient-Win64-Shipping.exe'), 'FortniteClient');
  assert.deepEqual(G.pickableApps([{ exe: 'obs64.exe' }, { exe: 'svchost.exe' }, { exe: 'blender.exe', title: 'B' }]).map((p) => p.exe), ['blender.exe', 'obs64.exe']);
  const m = G.parseProcPaths('"Name","Path"\r\n"eldenring","D:\\Games\\ER\\eldenring.exe"\r\n"Idle",""\r\n');
  assert.equal(m.get('eldenring.exe'), 'D:\\Games\\ER\\eldenring.exe'); assert.equal(m.size, 1);
});
