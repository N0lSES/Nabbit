// The effects' audio-thread code, as one text: src/player-fx.js makes its worklet from it (in the app and in the
// small window, lib/system/open-window.js).
const fs = require('fs');
const path = require('path');
const FILES = [['lib', 'audio', 'mastering.js'], ['lib', 'audio', 'fx-more.js'], ['lib', 'player', 'player-core.js'], ['lib', 'audio', 'pitch.js']];
let text = '';
module.exports = () => text || (text = FILES.map((f) => fs.readFileSync(path.join(__dirname, '..', '..', ...f), 'utf8')).join('\n'));
module.exports.FILES = FILES;
