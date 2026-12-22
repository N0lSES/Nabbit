// electron-builder's afterPack: names the base this Nabbit is built on (update-parts.js) in resources/base.txt.
const fs = require('fs');
const path = require('path');
const { baseOf, sha } = require('./update-parts');

module.exports = async ({ appOutDir, electronPlatformName, packager }) => {
  if (electronPlatformName !== 'win32') return;
  const electron = (packager.config && packager.config.electronVersion) || require('electron/package.json').version;
  const base = baseOf(appOutDir, [`electron ${electron}`, `icon ${sha(path.join(__dirname, '..', 'src', 'assets', 'icon.ico'))}`]);
  fs.writeFileSync(path.join(appOutDir, 'resources', 'base.txt'), base);
};
