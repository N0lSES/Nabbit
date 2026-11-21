// Regenerates converter/presets.default.json from a File Converter Settings XML.
// Usage: node scripts/import-presets.js <path to Settings.default.xml or Settings.user.xml>
// Presets that need File Converter's native CD/DVD ripping libraries (Extract CDA/DVD) are skipped.
const fs = require('fs');
const path = require('path');

const src = process.argv[2];
if (!src) {
  console.error('Usage: node scripts/import-presets.js <Settings.xml>');
  process.exit(1);
}
const decode = (s) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const xml = fs.readFileSync(src, 'utf8');
const presets = [];
for (const m of xml.matchAll(/<ConversionPreset\b([^>]*)>([\s\S]*?)<\/ConversionPreset>/g)) {
  const attr = (n) => decode((m[1].match(new RegExp(`\\b${n}="([^"]*)"`)) || [])[1] || '');
  const body = m[2];
  const name = attr('Name');
  if (/^Extract (CDA|DVD)/i.test(name)) continue;
  const settings = {};
  for (const s of body.matchAll(/<Settings Key="([^"]+)" Value="([^"]*)"\s*\/>/g)) settings[s[1]] = decode(s[2]);
  presets.push({
    name,
    outputType: attr('OutputType').toLowerCase(),
    inputTypes: [...body.matchAll(/<InputTypes>([^<]+)<\/InputTypes>/g)].map((x) => x[1].trim().toLowerCase()),
    inputPostConversionAction: ((body.match(/<InputPostConversionAction>([^<]+)</) || [])[1] || 'None').trim(),
    outputFileNameTemplate: decode(((body.match(/<OutputFileNameTemplate>([^<]*)</) || [])[1] || '(p)(f)').trim()),
    settings,
  });
}
const out = path.join(__dirname, '..', 'converter', 'presets.default.json');
fs.writeFileSync(out, JSON.stringify(presets, null, 2) + '\n');
console.log(`Wrote ${presets.length} presets to ${out}`);
