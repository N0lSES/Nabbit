// Release watcher (release-watch.bat): left running on this PC, it builds and posts a release whenever a
// request file appears, so a release can be started from elsewhere (Claude writes the file) with no one
// at the keyboard. One request at a time.
//
//   .nabbit-release               the request (any content); taken away as soon as it's seen
//   dist\release-status.json      { state: 'waiting' | 'running' | 'done' | 'failed', version, at, code }
//   dist\release-log.txt          everything build.bat release printed, for the last run
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const REQ = path.join(ROOT, '.nabbit-release');
const DIST = path.join(ROOT, 'dist');
const STATUS = path.join(DIST, 'release-status.json');
const LOG = path.join(DIST, 'release-log.txt');

const version = () => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version; } catch { return '?'; } };
function status(state, extra = {}) {
  fs.mkdirSync(DIST, { recursive: true });
  fs.writeFileSync(STATUS, JSON.stringify({ state, version: version(), at: new Date().toISOString(), ...extra }, null, 1));
}

let busy = false;
function run() {
  busy = true;
  const v = version();
  console.log(`\n[${new Date().toLocaleTimeString()}] Release requested: building and posting Nabbit ${v}…`);
  status('running');
  fs.mkdirSync(DIST, { recursive: true });
  const log = fs.createWriteStream(LOG);
  const child = spawn('cmd.exe', ['/d', '/s', '/c', 'build.bat release'], { cwd: ROOT, windowsHide: true });
  const out = (b) => { process.stdout.write(b); log.write(b); };
  child.stdout.on('data', out);
  child.stderr.on('data', out);
  child.on('close', (code) => {
    log.end();
    status(code === 0 ? 'done' : 'failed', { code });
    console.log(`[${new Date().toLocaleTimeString()}] ${code === 0 ? `Released ${v}.` : `Failed (exit ${code}): see dist\\release-log.txt.`} Waiting for the next one.`);
    busy = false;
  });
}

function check() {
  if (busy || !fs.existsSync(REQ)) return;
  try { fs.rmSync(REQ, { force: true }); } catch { return; } // (taken, so it runs once)
  run();
}

console.log(`Nabbit release watcher: waiting in ${ROOT}. A release starts when .nabbit-release appears. Close this window to stop.`);
status('waiting');
setInterval(check, 3000);
check();
