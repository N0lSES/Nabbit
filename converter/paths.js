// Output path helpers. Ported from File Converter's PathHelpers.cs
// (https://github.com/Th3Nekit/FileConverter, GPL-3.0).
const fs = require('fs');
const os = require('os');
const path = require('path');

// Windows known folders, used by the (p:d) (p:m) (p:v) (p:p) template tags.
const known = (name) => path.join(os.homedir(), name) + path.sep;

// Formats a date with .NET-style tokens, as used by the (d:yyyy-MM-dd) template tag.
function formatDate(date, format) {
  const pad = (n, l = 2) => String(n).padStart(l, '0');
  const h12 = date.getHours() % 12 || 12;
  const tokens = {
    yyyy: date.getFullYear(), yy: pad(date.getFullYear() % 100), MM: pad(date.getMonth() + 1), M: date.getMonth() + 1,
    dd: pad(date.getDate()), d: date.getDate(), HH: pad(date.getHours()), H: date.getHours(), hh: pad(h12), h: h12,
    mm: pad(date.getMinutes()), m: date.getMinutes(), ss: pad(date.getSeconds()), s: date.getSeconds(),
    tt: date.getHours() < 12 ? 'AM' : 'PM',
  };
  return format.replace(/yyyy|yy|MM|M|dd|d|HH|H|hh|h|mm|m|ss|s|tt/g, (t) => tokens[t]);
}

// Builds an output path from a preset's OutputFileNameTemplate, e.g. "(p)(f)" or "(p)(f) (n:i) of (n:c)".
function generateFilePathFromTemplate(inputFilePath, outputType, template, numberIndex = 1, numberMax = 1) {
  const inputExt = path.extname(inputFilePath).slice(1);
  const withoutExt = inputExt ? inputFilePath.slice(0, -(inputExt.length + 1)) : inputFilePath;
  const outputExt = outputType.toLowerCase();
  if (!template) return `${withoutExt}.${outputExt}`;

  const fileName = path.basename(withoutExt);
  let parent = path.dirname(withoutExt);
  if (!parent.endsWith(path.sep)) parent += path.sep;
  const directories = parent.slice(0, -1).split(path.sep);

  const rules = [
    ['(path)', parent], ['(p)', parent],
    ['(filename)', fileName], ['(f)', fileName], ['(F)', fileName.toUpperCase()],
    ['(outputext)', outputExt], ['(o)', outputExt], ['(O)', outputExt.toUpperCase()],
    ['(inputext)', inputExt], ['(i)', inputExt], ['(I)', inputExt.toUpperCase()],
    ['(p:d)', known('Documents')], ['(p:documents)', known('Documents')],
    ['(p:m)', known('Music')], ['(p:music)', known('Music')],
    ['(p:v)', known('Videos')], ['(p:videos)', known('Videos')],
    ['(p:p)', known('Pictures')], ['(p:pictures)', known('Pictures')],
  ];
  let out = template;
  for (const [tag, value] of rules) out = out.split(tag).join(value);
  directories.forEach((dir, index) => {
    const n = directories.length - index - 1;
    out = out.split(`(d${n})`).join(dir).split(`(D${n})`).join(dir.toUpperCase());
  });
  out = out.split('(n:i)').join(String(numberIndex)).split('(n:c)').join(String(numberMax));
  out = out.replace(/\(d:([^)]*)\)/g, (_, f) => formatDate(new Date(), f).replace(/\//g, '-').replace(/:/g, "'"));
  return `${out}.${outputExt}`;
}

// "file.mp4" -> "file (2).mp4" -> "file (3).mp4" ... until the path is free.
function generateUniquePath(p, reserved = []) {
  const ext = path.extname(p);
  const base = p.slice(0, p.length - ext.length);
  let candidate = p;
  for (let i = 2; fs.existsSync(candidate) || reserved.includes(candidate); i++) candidate = `${base} (${i})${ext}`;
  return candidate;
}

module.exports = { generateFilePathFromTemplate, generateUniquePath };
