// Where Nabbit starts (package.json's main). A music or video file opened with Nabbit in Windows gets the
// small window (lib/system/open-window.js): a program of its own, so it opens fast, never touches what the
// app is playing, and doesn't load the app at all. Everything else is the app (main.js).
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const openFiles = require('./lib/system/open-files');

const isFile = (f) => { try { return fs.statSync(f).isFile(); } catch { return false; } };
const ask = openFiles.parse(process.argv, isFile);
let settings = {};
if (ask) { try { settings = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'settings.json'), 'utf8')) || {}; } catch { /* the defaults */ } }
if (ask && (ask.quit || openFiles.wantsSmall(settings, ask.files))) require('./lib/system/open-window').start(ask, settings);
else require('./main.js');
