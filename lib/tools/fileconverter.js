// Built-in converter engine: File Converter 2.3 CustomVer
// (https://github.com/Th3Nekit/FileConverter, GPL-3.0), shipped inside Clipsmith at vendor/fileconverter/.
// `npm run setup` unpacks it there, and electron-builder copies it into the installed app's resources.
//
// Clipsmith drives it through its command line:
//   FileConverter.exe --conversion-preset "<preset name>" --input-files <list.txt>
// It shows its own progress window and exits with code 0 on success.
//
// File Converter finds its own Settings.default.xml through HKCU\Software\FileConverter\Path,
// so before launching the bundled copy Clipsmith points that value at it (per-user, no admin needed).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const REG_KEY = 'HKCU\\Software\\FileConverter';

// Packaged app: <install>/resources/vendor. Dev (npm start): ./vendor
const vendorDirs = () => [process.resourcesPath && path.join(process.resourcesPath, 'vendor'), path.join(__dirname, '..', '..', 'vendor')]
  .filter(Boolean).map((d) => path.resolve(d));

function bundledExe() {
  return vendorDirs().map((d) => path.join(d, 'fileconverter', 'FileConverter.exe')).find((p) => fs.existsSync(p)) || null;
}

function reg(args) {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve(null);
    execFile('reg', args, { windowsHide: true }, (err, stdout) => resolve(err ? null : stdout));
  });
}

async function registryPath() {
  const out = await reg(['query', REG_KEY, '/v', 'Path']);
  const m = out && out.match(/Path\s+REG_\w+\s+(.+)/);
  return m ? m[1].trim() : null;
}

const samePath = (a, b) => a && b && path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const isBundled = (exe) => vendorDirs().some((dir) => path.resolve(exe).toLowerCase().startsWith(dir.toLowerCase() + path.sep));

// Picks the engine and makes sure File Converter can find its settings.
// If the user also has File Converter installed on its own, use that install
// rather than repointing its registry entry (its right-click menu depends on it).
async function resolveEngine() {
  const registered = await registryPath();
  if (registered && fs.existsSync(registered)) return registered;

  const exe = bundledExe();
  if (!exe) return null;
  if (!samePath(registered, exe)) await reg(['add', REG_KEY, '/v', 'Path', '/t', 'REG_SZ', '/d', exe, '/f']);
  return exe;
}

const decode = (s) =>
  s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

// Presets the user edited in File Converter's settings window win over the defaults.
function settingsFile(exe) {
  const user = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'FileConverter', 'Settings.user.xml');
  const def = path.join(path.dirname(exe), 'Settings.default.xml');
  return [user, def].find((p) => fs.existsSync(p)) || null;
}

function loadPresets(exe) {
  const file = exe && settingsFile(exe);
  if (!file) return [];
  const xml = fs.readFileSync(file, 'utf8');
  const presets = [];
  const re = /<ConversionPreset\b([^>]*)>([\s\S]*?)<\/ConversionPreset>/g;
  let m;
  while ((m = re.exec(xml))) {
    const attrs = m[1];
    const name = (attrs.match(/\bName="([^"]*)"/) || [])[1];
    if (!name) continue;
    const outputType = (attrs.match(/\bOutputType="([^"]*)"/) || [])[1] || '';
    const inputTypes = [...m[2].matchAll(/<InputTypes>([^<]+)<\/InputTypes>/g)].map((x) => x[1].trim().toLowerCase());
    presets.push({ name: decode(name), outputType: outputType.toLowerCase(), inputTypes });
  }
  return presets;
}

// Builds the spawn command for a conversion job.
function buildJob(exe, preset, inputs) {
  const list = path.join(os.tmpdir(), `clipsmith-fc-${Date.now()}.txt`);
  fs.writeFileSync(list, inputs.join('\r\n'), 'utf8');
  return {
    bin: exe,
    args: ['--conversion-preset', preset, '--input-files', list],
    output: inputs[0],
    cleanup: () => fs.rm(list, { force: true }, () => {}),
  };
}

module.exports = { resolveEngine, isBundled, loadPresets, buildJob };
