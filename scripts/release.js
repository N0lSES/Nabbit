// Posts this version to GitHub Releases (build.bat release, after a build; or: node scripts/release.js).
// (.github/workflows/release.yml does all this on GitHub instead, when package.json's version changes on main.)
// No questions asked: it commits and pushes what's changed, then creates release v<version> (or updates
// it, if it's there already) with the installer, latest.yml (for Nabbit's updater) and both browser
// extensions, and the notes from CHANGELOG.md's section for this version. Needs Git and the GitHub CLI
// (gh), signed in once (scripts\github-publish.bat does that).
const fs = require('fs');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');

/** CHANGELOG.md → the notes for one version: the text under its heading ("## 0.3.3", "## Nabbit 0.3.3",
 *  "## [0.3.3]", "## v0.3.3 …"), up to the next version's heading. '' when it has none. */
function notesFor(changelog, version) {
  const lines = String(changelog || '').split(/\r?\n/);
  const esc = String(version).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const head = new RegExp(`^##\\s+(?:nabbit\\s+)?\\[?v?${esc}\\]?(?:\\s|$)`, 'i');
  const start = lines.findIndex((l) => head.test(l));
  if (start < 0) return '';
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) if (/^##\s/.test(lines[i])) { end = i; break; }
  return lines.slice(start + 1, end).join('\n').trim();
}

/** The files to attach, from dist/: [paths]. Throws when the installer for this version isn't there. */
function assetsFor(files, version) {
  const has = (re) => files.filter((f) => re.test(path.basename(f)));
  const v = String(version).replace(/\./g, '\\.');
  const exe = has(new RegExp(`setup.*${v}\\.exe$`, 'i'));
  if (!exe.length) throw new Error(`The installer for ${version} isn't in dist\\ (build it first: build.bat).`);
  // The small update and its update.json, when this build made them (both or neither).
  const up = has(new RegExp(`^nabbit update ${v}\\.exe$`, 'i')), json = has(/^update\.json$/i);
  const small = up.length && json.length ? [...up, ...json] : [];
  return [...exe, ...has(new RegExp(`setup.*${v}\\.exe\\.blockmap$`, 'i')), ...has(/^latest\.yml$/i), ...small, ...has(/^nabbit-firefox\.xpi$/i), ...has(/^nabbit-chrome\.zip$/i)];
}

function run(cmd, args, { quiet = false, ok = false } = {}) {
  const r = spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', shell: false, windowsHide: true });
  if (r.error) throw new Error(`${cmd} isn't installed (${r.error.code}).`);
  if (!quiet && r.stdout) process.stdout.write(r.stdout);
  if (r.status !== 0 && !ok) throw new Error(`${cmd} ${args.join(' ')} failed:\n${(r.stderr || r.stdout || '').trim()}`);
  return r;
}

// Pictures (svg, png …) that clash: GitHub's copy is kept. Copying files to this PC can add a little
// provenance label inside a picture, so the same picture can differ only by that: not a real clash.
const ASSET = /\.(svg|png|jpe?g|gif|webp|ico)$/i;
/** Commits what's changed, then brings in what's on GitHub since (a merged pull request, an edited
 *  README) with yours on top. Clashing pictures: GitHub's kept; any other clash: stops, nothing pushed.
 *  → the branch. */
function syncWithGitHub(version) {
  run('git', ['add', '-A'], { quiet: true });
  if (run('git', ['diff', '--cached', '--quiet'], { quiet: true, ok: true }).status !== 0) {
    run('git', ['commit', '-m', `Nabbit ${version}`], { quiet: true });
    console.log(`[OK] Committed the changes as "Nabbit ${version}"`);
  }
  const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim() || 'main';
  run('git', ['fetch', 'origin'], { quiet: true, ok: true });
  const behind = run('git', ['rev-list', '--count', `HEAD..origin/${branch}`], { quiet: true, ok: true });
  if (!(behind.status === 0 && Number(behind.stdout.trim()) > 0)) return branch;
  let r = run('git', ['pull', '--rebase', 'origin', branch], { quiet: true, ok: true });
  for (let i = 0; r.status !== 0 && i < 20; i++) {
    const clash = run('git', ['diff', '--name-only', '--diff-filter=U'], { quiet: true, ok: true }).stdout.split(/\r?\n/).filter(Boolean);
    if (!clash.length || clash.some((f) => !ASSET.test(f))) break;
    // (In a rebase, "ours" is GitHub's side.)
    for (const f of clash) { run('git', ['checkout', '--ours', '--', f], { quiet: true, ok: true }); run('git', ['add', '--', f], { quiet: true }); }
    console.log(`[OK] Kept GitHub's copy of ${clash.length} picture(s)`);
    r = spawnSync('git', ['-c', 'core.editor=true', 'rebase', '--continue'], { cwd: ROOT, encoding: 'utf8', windowsHide: true });
    // Nothing left of this commit once those are GitHub's: skip it.
    if (r.status !== 0 && /nothing to commit|no changes/i.test(`${r.stdout}${r.stderr}`)) r = spawnSync('git', ['rebase', '--skip'], { cwd: ROOT, encoding: 'utf8', windowsHide: true });
  }
  if (r.status !== 0) {
    run('git', ['rebase', '--abort'], { quiet: true, ok: true });
    throw new Error(`GitHub has changes that clash with yours (the same lines edited in both). Nothing was pushed or released. Run "git pull --rebase origin ${branch}" here and sort out the files it lists, then build.bat release again.\n${(r.stderr || r.stdout || '').trim()}`);
  }
  console.log(`[OK] Brought in ${behind.stdout.trim()} change(s) from GitHub first`);
  return branch;
}

function main() {
  // build.bat release runs this first with --sync: GitHub's changes in before the installer is built.
  if (process.argv.includes('--sync')) {
    const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
    if (!fs.existsSync(path.join(ROOT, '.git'))) return;
    syncWithGitHub(version);
    return;
  }
  const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  const tag = `v${version}`;
  console.log(`[..] Releasing Nabbit ${version} on GitHub…`);

  // gh and its sign-in.
  run('gh', ['--version'], { quiet: true });
  if (run('gh', ['auth', 'status'], { quiet: true, ok: true }).status !== 0) throw new Error('The GitHub CLI isn\'t signed in: run "gh auth login" once (or scripts\\github-publish.bat).');
  if (!fs.existsSync(path.join(ROOT, '.git'))) throw new Error('This folder isn\'t on GitHub yet: run scripts\\github-publish.bat once.');

  const dist = path.join(ROOT, 'dist');
  const files = assetsFor(fs.existsSync(dist) ? fs.readdirSync(dist).map((f) => path.join(dist, f)) : [], version);

  // The code: committed and pushed, so the release's tag is this code. (--ci: built on GitHub from code that's
  // there already, .github/workflows/release.yml: tagged as it is.)
  let branch;
  if (process.argv.includes('--ci')) branch = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
  else {
    branch = syncWithGitHub(version);
    run('git', ['push', '-u', 'origin', branch], { quiet: true });
    console.log(`[OK] Pushed ${branch}`);
  }

  // The notes.
  let notes = '';
  try { notes = notesFor(fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8'), version); } catch { notes = ''; }
  if (!notes) { notes = `Nabbit ${version}`; console.log(`[!] CHANGELOG.md has no section for ${version}: the release says just "Nabbit ${version}".`); }
  const notesFile = path.join(dist, `release-notes-${version}.md`);
  fs.writeFileSync(notesFile, notes);

  // The release: new, or the one there brought up to date (files replaced, notes rewritten).
  const there = run('gh', ['release', 'view', tag], { quiet: true, ok: true }).status === 0;
  if (there) {
    run('gh', ['release', 'upload', tag, ...files, '--clobber']);
    run('gh', ['release', 'edit', tag, '--title', `Nabbit ${version}`, '--notes-file', notesFile]);
    console.log(`[OK] Updated release ${tag}`);
  } else {
    run('gh', ['release', 'create', tag, ...files, '--title', `Nabbit ${version}`, '--notes-file', notesFile, '--target', branch]);
    console.log(`[OK] Released ${tag}`);
  }
  for (const f of files) console.log(`     ${path.basename(f)}`);
  const url = run('gh', ['release', 'view', tag, '--json', 'url', '-q', '.url'], { quiet: true, ok: true }).stdout.trim();
  if (url) console.log(`     ${url}`);
}

if (require.main === module) {
  try { main(); } catch (e) { console.error(`[X] ${e.message}`); process.exit(1); }
}
module.exports = { notesFor, assetsFor };
