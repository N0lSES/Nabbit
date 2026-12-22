// A stray word on a line of its own between two statements (a slip of the keyboard) still parses, and only
// fails when it runs: one hid every YouTube music video from 0.7.0 on. Looked for in all of Nabbit's code.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

test('no stray words between statements', () => {
  const root = path.join(__dirname, '..'), found = [];
  const libs = fs.readdirSync(path.join(root, 'lib')).map((d) => `lib/${d}`);
  for (const dir of ['.', ...libs, 'src', 'downloader', 'converter', 'scripts']) for (const f of fs.readdirSync(path.join(root, dir)).filter((n) => n.endsWith('.js') && n !== 'build-update.js')) { // (that one holds an installer script)
    const lines = fs.readFileSync(path.join(root, dir, f), 'utf8').split(/\r?\n/);
    lines.forEach((l, i) => { if (/^\s*[A-Za-z_$][\w$]*;?\s*$/.test(l) && !/^\s*(return|break|continue|debugger|else|do|try|finally)\b/.test(l) && !/^\s*\./.test(lines[i + 1] || '') && /[;}]\s*$/.test(lines[i - 1] || '')) found.push(`${dir}/${f}:${i + 1}: ${l.trim()}`); });
  }
  assert.deepStrictEqual(found, []);
});
