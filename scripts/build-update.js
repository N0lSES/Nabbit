// Builds the small update from dist/win-unpacked (npm run dist runs it after the Setup):
//   dist/Nabbit Update <version>.exe   Nabbit's own files only (update-parts.js: PARTS), for a Nabbit on the same base
//   dist/update.json                   what the app reads to know whether it fits: { version, base, file, size, sha512 }
// Uses the NSIS electron-builder already fetched for the Setup.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { PARTS } = require('./update-parts');

const ROOT = path.join(__dirname, '..');
const q = (s) => `"${String(s).replace(/\$/g, '$$$$').replace(/"/g, '$\\"')}"`;
const winPath = (p) => p.split('/').join('\\');

/** The NSIS script. parts: those in this build (a helper may be missing when its tools aren't installed). */
function script({ version, base, guid, resources, parts, icon, out }) {
  const each = (f) => parts.map((p, i) => f(p, i)).join('\n');
  const isDir = (p) => fs.statSync(path.join(resources, ...p.split('/'))).isDirectory();
  const src = (p) => path.join(resources, ...p.split('/'));
  return `Unicode true
SetCompressor /SOLID lzma
SetCompressorDictSize 64
Name "Nabbit ${version}"
OutFile ${q(out)}
Icon ${q(icon)}
RequestExecutionLevel user
AutoCloseWindow true
ShowInstDetails nevershow
BrandingText "Nabbit"
Caption "Updating Nabbit to ${version}"
VIProductVersion "${version.split('-')[0].split('.').concat('0', '0', '0').slice(0, 4).join('.')}"
VIAddVersionKey "ProductName" "Nabbit"
VIAddVersionKey "FileDescription" "Nabbit ${version} (update)"
VIAddVersionKey "FileVersion" "${version}"
VIAddVersionKey "LegalCopyright" "GPL-3.0-or-later"
Page instfiles
!include LogicLib.nsh
!define KEY "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${guid}"
!define NEW "$INSTDIR\\resources\\.update"
Var Why

; Nothing changed: say why (or, run by Nabbit, open it again and let it use the Setup).
Function GiveUp
  RMDir /r "\${NEW}"
  \${If} \${Silent}
    SetErrorLevel 2
    \${If} \${FileExists} "$INSTDIR\\Nabbit.exe"
      Exec '"$INSTDIR\\Nabbit.exe" --small-update-failed'
    \${EndIf}
  \${Else}
    SetErrorLevel 2
    MessageBox MB_YESNO|MB_ICONEXCLAMATION "$Why$\\r$\\n$\\r$\\nOpen the download page for the full Setup?" IDNO +2
    ExecShell "open" "https://github.com/N0lSES/Nabbit/releases/latest"
  \${EndIf}
  Quit
FunctionEnd

Function .onInit
  SetRegView 64
  \${If} $INSTDIR == ""
    ReadRegStr $INSTDIR HKCU "Software\\${guid}" InstallLocation
  \${EndIf}
  \${If} $INSTDIR == ""
    ReadRegStr $INSTDIR HKLM "Software\\${guid}" InstallLocation
  \${EndIf}
  \${If} $INSTDIR == ""
  \${OrIfNot} \${FileExists} "$INSTDIR\\Nabbit.exe"
    StrCpy $Why "Nabbit isn't installed on this PC, so there's nothing to update. Use the full Setup."
    Call GiveUp
  \${EndIf}
  ClearErrors
  FileOpen $0 "$INSTDIR\\resources\\base.txt" r
  FileRead $0 $1 32
  FileClose $0
  \${If} $1 != "${base}"
    StrCpy $Why "This small update doesn't fit the Nabbit you have (its engines are from another version). Use the full Setup this time."
    Call GiveUp
  \${EndIf}
FunctionEnd

; Nabbit closed: a running program's file can't be opened for writing.
Function WaitClosed
  StrCpy $2 0
  again:
  ClearErrors
  FileOpen $0 "$INSTDIR\\Nabbit.exe" a
  \${IfNot} \${Errors}
    FileClose $0
    Return
  \${EndIf}
  \${If} $2 == 0
  \${AndIfNot} \${Silent}
    MessageBox MB_OKCANCEL|MB_ICONINFORMATION "Nabbit is open. It will be closed, updated and opened again." IDOK +2
    Quit
    nsExec::Exec '"$SYSDIR\\taskkill.exe" /F /IM Nabbit.exe'
    Pop $0
  \${EndIf}
  IntOp $2 $2 + 1
  \${If} $2 == 60 ; 15 seconds: it isn't closing by itself
    nsExec::Exec '"$SYSDIR\\taskkill.exe" /F /IM Nabbit.exe'
    Pop $0
  \${EndIf}
  \${If} $2 > 100
    StrCpy $Why "Nabbit is still open and couldn't be closed. Nothing was changed."
    Call GiveUp
  \${EndIf}
  Sleep 250
  Goto again
FunctionEnd

Section
  SetRegView 64
  Call WaitClosed
${each((p) => (/\.exe$/.test(p) ? `  nsExec::Exec '"$SYSDIR\\taskkill.exe" /F /IM ${path.basename(p)}'\n  Pop $0` : '')).replace(/\n+/g, '\n')}
  ; All of it unpacked beside the old files first, so a full disk or a bad download changes nothing.
  RMDir /r "\${NEW}"
  ClearErrors
${each((p, i) => (isDir(p) ? `  SetOutPath "\${NEW}\\${i}"\n  File /r ${q(path.join(src(p), '*'))}` : `  SetOutPath "\${NEW}"\n  File ${q(`/oname=${i}`)} ${q(src(p))}`))}
  SetOutPath "$INSTDIR"
  \${If} \${Errors}
    StrCpy $Why "The new files couldn't be written (is the disk full?). Nothing was changed."
    Call GiveUp
  \${EndIf}
  ; Then swapped in, keeping the old ones until every swap has worked.
  CreateDirectory "\${NEW}\\old"
${each((p, i) => `  \${If} \${FileExists} "$INSTDIR\\resources\\${winPath(p)}"
    Rename "$INSTDIR\\resources\\${winPath(p)}" "\${NEW}\\old\\${i}"
  \${EndIf}
  IfErrors undo
  Rename "\${NEW}\\${i}" "$INSTDIR\\resources\\${winPath(p)}"
  IfErrors undo`)}
  Goto done
  undo:
${each((p, i) => `  \${If} \${FileExists} "\${NEW}\\old\\${i}"
    ${isDir(p) ? 'RMDir /r' : 'Delete'} "$INSTDIR\\resources\\${winPath(p)}"
    Rename "\${NEW}\\old\\${i}" "$INSTDIR\\resources\\${winPath(p)}"
  \${EndIf}`)}
  StrCpy $Why "Some of Nabbit's files are in use, so it was left as it was."
  Call GiveUp
  done:
  RMDir /r "\${NEW}"
  ReadRegStr $0 HKCU "\${KEY}" DisplayVersion
  \${If} $0 != ""
    WriteRegStr HKCU "\${KEY}" DisplayVersion "${version}"
  \${EndIf}
  Exec '"$INSTDIR\\Nabbit.exe" --updated'
SectionEnd
`;
}

async function main() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const dist = path.join(ROOT, 'dist'), resources = path.join(dist, 'win-unpacked', 'resources');
  const base = fs.readFileSync(path.join(resources, 'base.txt'), 'utf8').trim();
  if (!/^[0-9a-f]{32}$/.test(base)) throw new Error('dist\\win-unpacked has no base.txt (build the Setup first: npm run dist)');
  const { getMakeNsisPath } = require('app-builder-lib/out/toolsets/windows');
  const { UUID } = require('builder-util-runtime');
  const guid = UUID.v5(pkg.build.appId, UUID.parse('50e065bc-3134-11e6-9bab-38c9862bdaf3')); // (the Setup's own key: electron-builder's rule)
  const file = `Nabbit Update ${pkg.version}.exe`, out = path.join(dist, file);
  const nsi = path.join(dist, 'update.nsi');
  // (BOM: makensis reads it as UTF-8)
  fs.writeFileSync(nsi, `\uFEFF${script({ version: pkg.version, base, guid, resources, parts: PARTS.filter((p) => fs.existsSync(path.join(resources, ...p.split('/')))), icon: path.join(ROOT, 'src', 'assets', 'icon.ico'), out })}`);
  const nsis = await getMakeNsisPath();
  const r = spawnSync(nsis.path, ['-V2', '-WX', nsi], { encoding: 'utf8', env: { ...process.env, ...(nsis.env || {}) }, shell: /\.cmd$/i.test(nsis.path), windowsHide: true });
  if (r.error || r.status !== 0) throw new Error(`makensis: ${(r.error && r.error.message) || `${r.stdout}${r.stderr}`.trim()}`);
  fs.rmSync(nsi, { force: true });
  const data = fs.readFileSync(out);
  fs.writeFileSync(path.join(dist, 'update.json'), `${JSON.stringify({ version: pkg.version, base, file, size: data.length, sha512: crypto.createHash('sha512').update(data).digest('base64') }, null, 2)}\n`);
  console.log(`[OK] Small update: dist\\${file} (${(data.length / 1048576).toFixed(1)} MB, base ${base.slice(0, 8)})`);
}

if (require.main === module) {
  // Without it a release still works: everyone gets the Setup, as before.
  for (const f of ['update.json']) fs.rmSync(path.join(ROOT, 'dist', f), { force: true });
  main().catch((e) => { console.error(`[!] The small update wasn't built (the Setup is fine): ${e.message}`); });
}
module.exports = { script };
