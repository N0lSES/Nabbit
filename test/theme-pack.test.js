const test = require('node:test');
const assert = require('node:assert');
const T = require('../lib/system/theme-pack');

const ZIP = Buffer.from('UEsDBBQAAAAIABG9fl2l1EC1MAAAADAAAAAVAAAAQ29vbCBUaGVtZS90aGVtZS5qc29uq1bKS8xNVbJSUHLOz89RCMlIzU1V0lFQKkssKlayUqhW0tVNSgdJKxsYGCjV1gIAUEsDBBQAAAAIABG9fl35rITeCQAAACwBAAAUAAAAQ29vbCBUaGVtZS90aGVtZS5jc3NLrK5NHEXEIQBQSwMEFAAAAAgAEb1+XebJQTsLAAAA6AMAABUAAABDb29sIFRoZW1lL2ltZy9iZy5wbmerqBgFo2AUDHcAAFBLAwQUAAAACAARvX5dgxbcjAMAAAABAAAAEwAAAENvb2wgVGhlbWUvZXZpbC5leGWrAABQSwMEFAAAAAgAEb1+XUO/pqMEAAAAAgAAABAAAABvdGhlci90aGVtZS5qc29uq64FAFBLAQIUAxQAAAAIABG9fl2l1EC1MAAAADAAAAAVAAAAAAAAAAAAAACAAQAAAABDb29sIFRoZW1lL3RoZW1lLmpzb25QSwECFAMUAAAACAARvX5d+ayE3gkAAAAsAQAAFAAAAAAAAAAAAAAAgAFjAAAAQ29vbCBUaGVtZS90aGVtZS5jc3NQSwECFAMUAAAACAARvX5d5slBOwsAAADoAwAAFQAAAAAAAAAAAAAAgAGeAAAAQ29vbCBUaGVtZS9pbWcvYmcucG5nUEsBAhQDFAAAAAgAEb1+XYMW3IwDAAAAAQAAABMAAAAAAAAAAAAAAIAB3AAAAENvb2wgVGhlbWUvZXZpbC5leGVQSwECFAMUAAAACAARvX5dQ7+mowQAAAACAAAAEAAAAAAAAAAAAAAAgAEQAQAAb3RoZXIvdGhlbWUuanNvblBLBQYAAAAABQAFAEcBAABCAQAAAAA=', 'base64') // a folder zipped by another program (deflated), with an .exe and a second theme.json in it;

test('theme-pack: a theme round-trips through one file', () => {
  const files = [
    { name: 'theme.json', data: Buffer.from(JSON.stringify({ name: 'Ink', vars: { '--bg': '#000' }, background: 'img/bg.png' })) },
    { name: 'theme.css', data: Buffer.from('body{}') },
    { name: 'img/bg.png', data: Buffer.alloc(5000, 7) },
  ];
  const r = T.readTheme(T.pack(files));
  assert.equal(r.manifest.name, 'Ink');
  assert.deepStrictEqual(r.files.map((f) => f.name), ['theme.json', 'theme.css', 'img/bg.png']);
  assert.ok(r.files[2].data.equals(files[2].data));
});

test('theme-pack: a zipped folder (deflated) imports, keeping only theme files', () => {
  const r = T.readTheme(ZIP);
  assert.equal(r.manifest.name, 'Cool Theme');
  assert.deepStrictEqual(r.files.map((f) => f.name).sort(), ['img/bg.png', 'theme.css', 'theme.json']);
  assert.equal(r.files.find((f) => f.name === 'theme.css').data.toString(), 'a{}'.repeat(100));
});

test('theme-pack: not a theme', () => {
  assert.throws(() => T.readTheme(Buffer.from('hello')), /not a zip/);
  assert.throws(() => T.readTheme(T.pack([{ name: 'x.png', data: Buffer.alloc(3) }])), /no theme\.json/);
  assert.throws(() => T.readTheme(T.pack([{ name: 'theme.json', data: Buffer.from('{nope') }])), /valid JSON/);
});

test('theme-pack: folder names', () => {
  assert.equal(T.folderFor('Cool Théme!'), 'cool-theme');
  assert.equal(T.folderFor('Cool', ['cool', 'cool-2']), 'cool-3');
  assert.equal(T.folderFor('★'), 'theme');
});
