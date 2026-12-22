// Nation Style: the round logo with coloured wave layers bursting out of it to the music, over a
// moving backdrop with particles and the song's name (the look of the big music-channel videos).
// Written for Nabbit, drawn on a 2D canvas: the settings follow the usual editor's panels — Layers,
// Shape, Motion, Effects, Logo, Backdrop, Particles, Text.
(() => {
  'use strict';
  if (!window.Visualizer) return;
  const TAU = Math.PI * 2;
  const MAXL = 8;
  const LAYER_COLORS = ['#ffffff', '#9e1515', '#d32f2f', '#ff5252', '#ffeb3b', '#fbc02d', '#ffffff', '#7c4dff'];
  const opt = (...xs) => xs.map(([value, label]) => ({ value, label }));
  const params = [
    { key: 'layers', label: 'Layers', type: 'int', min: 1, max: MAXL, default: 4, group: 'Layers', hint: 'Wave layers, the first in front' },
    ...LAYER_COLORS.map((c, i) => ({ key: `c${i + 1}`, label: `Layer ${i + 1}`, type: 'color', default: c, group: 'Layers' })),

    { key: 'shape', label: 'Shape', type: 'select', group: 'Shape', default: 'circle', options: opt(['circle', 'Circle'], ['flat', 'Flat']) },
    { key: 'direction', label: 'Direction', type: 'select', group: 'Shape', default: 'out', options: opt(['in', 'Inward'], ['out', 'Outward']) },
    { key: 'style', label: 'Style', type: 'select', group: 'Shape', default: 'solid', options: opt(['solid', 'Solid'], ['bar', 'Round bar'], ['square', 'Square bar'], ['point', 'Point'], ['line', 'Line']) },
    { key: 'points', label: 'Point count', type: 'int', min: 16, max: 256, default: 100, group: 'Shape', hint: 'How many points make up each wave' },
    { key: 'reflect', label: 'Reflection', type: 'select', group: 'Shape', default: 'vertical', options: opt(['none', 'None'], ['vertical', 'Vertical'], ['across', 'Across'], ['3', '3-way'], ['4', '4-way']) },
    { key: 'mode', label: 'Layering', type: 'select', group: 'Shape', default: 'combo', hint: 'Web: each layer a moment behind the one in front. Stack: each one taller. Combo: both. Scale: each one bigger', options: opt(['web', 'Web'], ['stack', 'Stack'], ['combo', 'Combo'], ['scale', 'Scale']) },
    { key: 'smooth', label: 'Smooth', type: 'toggle', default: true, group: 'Shape' },
    { key: 'invert', label: 'Invert spectrum', type: 'toggle', default: false, group: 'Shape', hint: 'The highs where the bass was' },
    { key: 'hollow', label: 'Hollow centre', type: 'toggle', default: false, group: 'Shape', hint: 'The backdrop shows through the middle (with no logo)' },
    { key: 'diameter', label: 'Diameter', type: 'range', min: 5, max: 100, step: 1, default: 30, group: 'Shape' },
    { key: 'x', label: 'X position', type: 'range', min: -50, max: 50, step: 1, default: 0, group: 'Shape' },
    { key: 'y', label: 'Y position', type: 'range', min: -50, max: 50, step: 1, default: 0, group: 'Shape' },
    { key: 'height', label: 'Wave height', type: 'range', min: 0, max: 1000, step: 1, default: 250, group: 'Shape' },
    { key: 'sep', label: 'Separation', type: 'range', min: 0, max: 100, step: 1, default: 0, group: 'Shape', hint: 'How far apart the layers are' },
    { key: 'rotation', label: 'Rotation', type: 'range', min: -180, max: 180, step: 1, default: 0, group: 'Shape' },

    { key: 'spectrum', label: 'Spectrum', type: 'select', group: 'Motion', default: 'bass', hint: 'Bass: the low end spread round the circle. Wide: everything', options: opt(['bass', 'Bass'], ['wide', 'Wide']) },
    { key: 'delay', label: 'Wave delay', type: 'toggle', default: true, group: 'Motion', hint: 'Each layer follows the one in front a moment later' },
    { key: 'drift', label: 'Drift', type: 'toggle', default: false, group: 'Motion', hint: 'The circle wanders slowly' },
    { key: 'rumble', label: 'Rumble', type: 'range', min: 0, max: 100, step: 1, default: 100, group: 'Motion', hint: 'Scales the shake (0: none)' },
    { key: 'shakeAmp', label: 'Shake amplitude', type: 'range', min: 0, max: 200, step: 0.5, default: 0, group: 'Motion', hint: 'How far it shakes (pixels on a 1080p picture). Leave it at 0 and let a Response box raise it, to shake only when that box fills (on kicks)' },
    { key: 'shakeFreq', label: 'Shake frequency', type: 'range', min: 0.5, max: 60, step: 0.5, default: 60, group: 'Motion', hint: 'Shakes a second (Hz): low is a slow sway, high a buzz' },
    { key: 'shakeBlur', label: 'Motion blur', type: 'toggle', default: true, group: 'Motion', hint: 'The shake smears along its path' },
    { key: 'shakeBlurLen', label: 'Motion blur length', type: 'range', min: 0, max: 100, step: 1, default: 30, group: 'Motion', hint: 'How long the smear is' },
    { key: 'bounce', label: 'Bounce', type: 'range', min: 0, max: 100, step: 1, default: 100, group: 'Motion', hint: 'Grows with the bass' },
    { key: 'spin', label: 'Spin', type: 'toggle', default: false, group: 'Motion' },
    { key: 'spinSpeed', label: 'Spin speed', type: 'range', min: -100, max: 100, step: 1, default: 20, group: 'Motion' },

    { key: 'glow', label: 'Glow', type: 'toggle', default: true, group: 'Effects' },
    { key: 'glowType', label: 'Glow type', type: 'select', group: 'Effects', default: 'inner', options: opt(['outer', 'Outer'], ['inner', 'Inner']), hint: 'Outer: light around the waves. Inner: their edges lit' },
    { key: 'glowBlur', label: 'Glow blur', type: 'range', min: 0, max: 100, step: 1, default: 18, group: 'Effects' },
    { key: 'glowScale', label: 'Glow scale', type: 'range', min: 0, max: 100, step: 1, default: 10, group: 'Effects' },
    { key: 'logoGlow', label: 'Logo glow', type: 'toggle', default: false, group: 'Effects' },
    { key: 'fire', label: 'Fire', type: 'toggle', default: false, group: 'Effects', hint: 'Flames rise off the waves' },
    { key: 'shadow', label: 'Shadow', type: 'toggle', default: false, group: 'Effects' },

    { key: 'logoMode', label: 'Logo', type: 'select', group: 'Logo', default: 'image', options: opt(['nabbit', 'Nabbit'], ['cover', 'Song cover'], ['image', 'Your picture (Nabbit if none)'], ['none', 'None']) },
    { key: 'logo', label: 'Picture', type: 'image', none: 'Nabbit', group: 'Logo' },
    { key: 'imageSize', label: 'Image size', type: 'range', min: 0, max: 100, step: 1, default: 100, group: 'Logo', hint: 'Of the circle' },
    { key: 'logoBg', label: 'Behind it', type: 'color', default: '#ffffff', group: 'Logo' },

    { key: 'bgMode', label: 'Mode', type: 'select', group: 'Backdrop', default: 'color', options: opt(['cover', 'Song cover'], ['canvas', 'Song canvas (its loop)'], ['video', 'Music video (Video on in the player)'], ['image', 'Your picture'], ['color', 'Colour'], ['none', 'Black']) },
    { key: 'bgImage', label: 'Picture', type: 'image', none: 'None', group: 'Backdrop' },
    { key: 'bgColor', label: 'Colour', type: 'color', default: '#242424', group: 'Backdrop' },
    { key: 'bgReflect', label: 'Reflection', type: 'select', group: 'Backdrop', default: 'none', options: opt(['none', 'None'], ['2', '2-way'], ['4', '4-way']) },
    { key: 'bgReflectRot', label: 'Rotate reflection', type: 'int', min: 0, max: 3, default: 0, group: 'Backdrop', hint: '× 90°' },
    { key: 'bgRotate', label: 'Rotate', type: 'int', min: 0, max: 3, default: 0, group: 'Backdrop', hint: '× 90°' },
    { key: 'bgAdjust', label: 'Adjust', type: 'toggle', default: false, group: 'Backdrop' },
    { key: 'bgBright', label: 'Brightness', type: 'range', min: 0, max: 200, step: 1, default: 100, group: 'Backdrop' },
    { key: 'bgContrast', label: 'Contrast', type: 'range', min: 0, max: 200, step: 1, default: 100, group: 'Backdrop' },
    { key: 'bgSat', label: 'Saturation', type: 'range', min: 0, max: 200, step: 1, default: 100, group: 'Backdrop' },
    { key: 'bgBlur', label: 'Blur', type: 'range', min: 0, max: 40, step: 1, default: 0, group: 'Backdrop' },
    { key: 'bgFilter', label: 'Filter', type: 'toggle', default: true, group: 'Backdrop', hint: 'Darker, with dark edges, so the waves stand out' },
    { key: 'bgFilterAmt', label: 'Filter amount', type: 'range', min: 0, max: 100, step: 1, default: 45, group: 'Backdrop' },
    { key: 'bgMove', label: 'Movement', type: 'select', group: 'Backdrop', default: 'zoom', options: opt(['none', 'None'], ['drift', 'Drift'], ['rumble', 'Rumble'], ['zoom', 'Zoom']) },
    { key: 'bgIntensity', label: 'Intensity', type: 'range', min: 0, max: 100, step: 1, default: 20, group: 'Backdrop' },
    { key: 'motionBlur', label: 'Motion blur', type: 'range', min: 0, max: 100, step: 1, default: 20, group: 'Backdrop', hint: 'Trails behind what moves' },

    { key: 'particles', label: 'Particles', type: 'toggle', default: true, group: 'Particles' },
    { key: 'pDir', label: 'Direction', type: 'select', group: 'Particles', default: 'out', options: opt(['right', 'Right'], ['left', 'Left'], ['up', 'Up'], ['down', 'Down'], ['out', 'Out'], ['flock', 'Flock']) },
    { key: 'pReactive', label: 'Reactive speed', type: 'toggle', default: true, group: 'Particles', hint: 'Faster when the music is louder' },
    { key: 'pCount', label: 'Count', type: 'int', min: 0, max: 600, default: 600, group: 'Particles' },
    { key: 'pSize', label: 'Size', type: 'range', min: 0.5, max: 8, step: 0.1, default: 0.6, group: 'Particles' },
    { key: 'pSpeed', label: 'Speed', type: 'range', min: 0, max: 100, step: 1, default: 30, group: 'Particles' },
    { key: 'pColor1', label: 'Colour 1', type: 'color', default: '#ffffff', group: 'Particles' },
    { key: 'pColor2', label: 'Colour 2', type: 'color', default: '#999999', group: 'Particles' },

    { key: 'text', label: 'Text', type: 'select', group: 'Text', default: 'none', options: opt(['both', 'Artist and title'], ['title', 'Title'], ['artist', 'Artist'], ['none', 'None']) },
    { key: 'textY', label: 'Position', type: 'range', min: 0, max: 100, step: 1, default: 84, group: 'Text', hint: 'From the top' },
    { key: 'textSize', label: 'Size', type: 'range', min: 10, max: 120, step: 1, default: 40, group: 'Text' },
    { key: 'textColor', label: 'Colour', type: 'color', default: '#ffffff', group: 'Text' },
    { key: 'textFont', label: 'Font', type: 'select', group: 'Text', default: 'sans', options: opt(['sans', 'Plain'], ['display', 'Wide'], ['mono', 'Mono'], ['serif', 'Serif']) },
    { key: 'textShadow', label: 'Text shadow', type: 'toggle', default: true, group: 'Text' },
  ];

  // The numbers behind how it moves (the Tuning window): send them over and they become the defaults.
  const tuning = [
    { key: 'engine', label: 'Engine', type: 'select', default: 'cava', group: 'Sound in', options: [{ value: 'cava', label: 'CAVA (smooth mountains)' }, { value: 'classic', label: 'Classic (the settings below)' }], hint: 'CAVA: linear levels, a long FFT for the bass, gravity and Monstercat slopes (after CAVA, MIT). Classic: Floor, Curve, Spread …' },
    { key: 'cNoise', label: 'Noise reduction', type: 'range', min: 0, max: 0.99, step: 0.01, default: 0, group: 'CAVA', hint: 'Higher: calmer and slower (CAVA\'s default 0.77)' },
    { key: 'cGravity', label: 'Gravity', type: 'range', min: 0, max: 4, step: 0.05, default: 0, group: 'CAVA', hint: 'How fast the waves drop' },
    { key: 'cMonster', label: 'Monstercat', type: 'range', min: 0, max: 3, step: 0.05, default: 3, group: 'CAVA', hint: 'Each peak slopes down to its neighbours (0: off; higher: wider mountains)' },
    { key: 'cWaves', label: 'Waves', type: 'range', min: 0, max: 20, step: 0.1, default: 0, group: 'CAVA', hint: 'Instead of Monstercat: rounded hills (0: off)' },
    { key: 'cAuto', label: 'Auto sensitivity', type: 'toggle', default: false, group: 'CAVA' },
    { key: 'cSens', label: 'Sensitivity', type: 'range', min: 0.05, max: 5, step: 0.01, default: 5, group: 'CAVA' },
    { key: 'cBassCut', label: 'Long FFT below Hz', type: 'int', min: 50, max: 1000, default: 1000, group: 'CAVA', hint: 'Bars under this use the long FFT (2.9 Hz apart, slower)' },
    { key: 'lowHz', label: 'Lowest Hz', type: 'int', min: 10, max: 2000, default: 10, group: 'Sound in', hint: 'Bass spectrum: where it starts' },
    { key: 'bassHz', label: 'Bass top Hz', type: 'int', min: 30, max: 10000, default: 30, group: 'Sound in', hint: 'Bass spectrum: where it ends' },
    { key: 'wideHz', label: 'Wide top Hz', type: 'int', min: 200, max: 22000, default: 2000, group: 'Sound in' },
    { key: 'bands', label: 'Bands', type: 'int', min: 6, max: 128, default: 50, group: 'Sound in', hint: 'How many pieces the spectrum is cut into for each half. Fewer: bigger, rounder lobes' },
    { key: 'tilt', label: 'Tilt (dB/oct)', type: 'range', min: -6, max: 12, step: 0.5, default: 12, group: 'Sound in', hint: 'Lifts the higher bands so the deep bass doesn\'t bunch into one lump (music is loudest down low)' },
    { key: 'floor', label: 'Floor', type: 'range', min: 0, max: 0.9, step: 0.01, default: 0, group: 'Level', hint: 'Below this nothing moves (0 … 1 of the spectrum level)' },
    { key: 'gain', label: 'Gain', type: 'range', min: 0.1, max: 5, step: 0.01, default: 5, group: 'Level' },
    { key: 'curve', label: 'Curve', type: 'range', min: 0.5, max: 4, step: 0.05, default: 0.5, group: 'Level', hint: 'Higher: quiet parts stay small, loud ones stand out' },
    { key: 'contrast', label: 'Contrast', type: 'range', min: 0, max: 1, step: 0.01, default: 0, group: 'Level', hint: 'Takes away what all bands share, so the loud ones stand out as lobes instead of the whole ring swelling' },
    { key: 'soft', label: 'Soft top', type: 'range', min: 0, max: 4, step: 0.05, default: 0, group: 'Level', hint: 'Rounds off the tallest peaks so no single band shoots out' },
    { key: 'cap', label: 'Cap', type: 'range', min: 0.1, max: 2, step: 0.01, default: 0.1, group: 'Level', hint: 'The most a wave can reach' },
    { key: 'autoGain', label: 'Auto level', type: 'toggle', default: false, group: 'Level', hint: 'Follows how loud the song is, so quiet and loud songs move alike' },
    { key: 'agFloor', label: 'Auto level floor', type: 'range', min: 0.05, max: 1, step: 0.01, default: 0.05, group: 'Level', hint: 'Quiet songs are never pushed up more than this allows' },
    { key: 'agTarget', label: 'Auto level target', type: 'range', min: 0.2, max: 1, step: 0.01, default: 1, group: 'Level', hint: 'Where the loudest band lands (1: the full height)' },
    { key: 'agFall', label: 'Auto level fall', type: 'range', min: 0.01, max: 2, step: 0.01, default: 2, group: 'Level', hint: 'How fast it gets used to a quieter part (per second)' },
    { key: 'blur', label: 'Spread', type: 'range', min: 0, max: 12, step: 0.1, default: 2, group: 'Smoothness', hint: 'Each band blends with its neighbours: rounds the peaks and irons out ripples (Classic: in bands; CAVA: as if there were 80)' },
    { key: 'attack', label: 'Rise', type: 'range', min: 0.02, max: 1, step: 0.01, default: 1, group: 'Smoothness', hint: 'How fast a wave grows (1: at once)' },
    { key: 'release', label: 'Fall', type: 'range', min: 0.01, max: 1, step: 0.01, default: 1, group: 'Smoothness', hint: 'How fast it sinks back' },
    { key: 'tension', label: 'Curve tension', type: 'range', min: 0, max: 1, step: 0.01, default: 0, group: 'Smoothness', hint: 'How round the line between bands is' },
    { key: 'ampR', label: 'Height scale', type: 'range', min: 0.1, max: 3, step: 0.01, default: 3, group: 'Layers', hint: 'Wave height × the radius' },
    { key: 'delayF', label: 'Delay frames', type: 'int', min: 0, max: 12, default: 4, group: 'Layers', hint: 'Each layer this many frames behind the one in front' },
    { key: 'stepH', label: 'Height step', type: 'range', min: 0, max: 1, step: 0.01, default: 0.29, group: 'Layers', hint: 'Each layer this much taller (× Separation)' },
    { key: 'stepR', label: 'Size step', type: 'range', min: 0, max: 0.2, step: 0.001, default: 0.2, group: 'Layers', hint: 'Each layer this much bigger (× Separation)' },
    { key: 'bassAttack', label: 'Bass rise', type: 'range', min: 0.02, max: 1, step: 0.01, default: 0.5, group: 'Bounce & rumble' },
    { key: 'bassRelease', label: 'Bass fall', type: 'range', min: 0.01, max: 1, step: 0.01, default: 0.12, group: 'Bounce & rumble' },
    { key: 'bounceMax', label: 'Bounce most', type: 'range', min: 0, max: 1, step: 0.01, default: 0.22, group: 'Bounce & rumble', hint: 'At Bounce 100, the circle grows by this much' },
    { key: 'glowAlpha', label: 'Glow strength', type: 'range', min: 0, max: 1, step: 0.01, default: 0.9, group: 'Look' },
  ];

  const hexRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const rgba = (h, a) => { const [r, g, b] = hexRgb(h); return `rgba(${r},${g},${b},${a})`; };
  const lighten = (h, k) => { const [r, g, b] = hexRgb(h).map((c) => Math.round(c + (255 - c) * k)); return `rgb(${r},${g},${b})`; };
  const imgOk = (im) => !!im && ((im.naturalWidth || im.videoWidth || im.width) > 0);
  const dims = (im) => [im.naturalWidth || im.videoWidth || im.width, im.naturalHeight || im.videoHeight || im.height];
  // Draws im to cover (x, y, w, h), cropped from the middle.
  function cover(ctx, im, x, y, w, h) {
    const [iw, ih] = dims(im);
    if (!iw || !ih) return;
    const k = Math.max(w / iw, h / ih), sw = w / k, sh = h / k;
    ctx.drawImage(im, (iw - sw) / 2, (ih - sh) / 2, sw, sh, x, y, w, h);
  }
  function fontOf(name) {
    const css = getComputedStyle(document.documentElement);
    if (name === 'display') return css.getPropertyValue('--display').trim() || 'sans-serif';
    if (name === 'mono') return css.getPropertyValue('--mono').trim() || 'monospace';
    if (name === 'serif') return 'Georgia, "Times New Roman", serif';
    return '"Segoe UI", Roboto, Helvetica, Arial, sans-serif';
  }

  // Built-in presets (the Preset menu, after Default): made in the app and copied out with Tuning → Copy presets.
  const PRESETS = [
    { name: "Hype", data: {"params":{"layers":2,"c1":"#ffffff","c2":"#9e1515","c3":"#d32f2f","c4":"#ff5252","c5":"#ffeb3b","c6":"#fbc02d","c7":"#ffffff","c8":"#7c4dff","shape":"circle","direction":"out","style":"line","points":100,"reflect":"across","mode":"combo","smooth":true,"invert":false,"hollow":false,"diameter":21,"x":0,"y":0,"height":509,"sep":20,"rotation":0,"spectrum":"bass","delay":true,"drift":false,"rumble":100,"shakeAmp":0,"shakeFreq":60,"shakeBlur":true,"shakeBlurLen":21,"bounce":100,"spin":false,"spinSpeed":20,"glow":true,"glowType":"inner","glowBlur":18,"glowScale":10,"logoGlow":true,"fire":false,"shadow":false,"logoMode":"image","logo":"","imageSize":100,"logoBg":"#ffffff","bgMode":"color","bgImage":"","bgColor":"#433737","bgReflect":"none","bgReflectRot":0,"bgRotate":0,"bgAdjust":false,"bgBright":100,"bgContrast":100,"bgSat":100,"bgBlur":0,"bgFilter":true,"bgFilterAmt":45,"bgMove":"zoom","bgIntensity":20,"motionBlur":20,"particles":true,"pDir":"flock","pReactive":true,"pCount":600,"pSize":0.6,"pSpeed":10,"pColor1":"#ffffff","pColor2":"#808080","text":"none","textY":84,"textSize":40,"textColor":"#ffffff","textFont":"sans","textShadow":true},"tuning":{"engine":"cava","cNoise":0,"cGravity":0,"cMonster":3,"cWaves":0,"cAuto":false,"cSens":5,"cBassCut":50,"lowHz":20,"bassHz":30,"wideHz":2000,"bands":50,"tilt":12,"floor":0,"gain":5,"curve":0.5,"contrast":0,"soft":0,"cap":0.5,"autoGain":false,"agFloor":0.05,"agTarget":1,"agFall":2,"blur":2,"attack":1,"release":1,"tension":0,"ampR":3,"delayF":4,"stepH":0.29,"stepR":0.2,"bassAttack":0.5,"bassRelease":0.12,"bounceMax":0.22,"glowAlpha":0.9},"common":{"gain":0.7,"smooth":0,"beat":1.05,"analyzer":"bank","bpo":"36","release":305,"dbFloor":30,"res":"1","fps":"0"},"response":{"adj":{"scale":1},"ranges":[{"on":true,"lo":30,"hi":336,"yLo":0.5083261069688223,"yHi":0.6061867746022725,"type":"avg","falloff":"instant","time":0.4,"outs":[{"on":true,"target":"bounce","mode":"add","min":-1,"max":200},{"on":true,"target":"shakeAmp","mode":"add","min":0,"max":40},{"on":true,"target":"bgFilterAmt","mode":"add","min":0,"max":25}],"color":"#4caf50"},{"on":true,"lo":20,"hi":118.249702904255,"yLo":0.5449511013432996,"yHi":0.8868502770392319,"type":"peak","falloff":"instant","time":0.39,"outs":[{"on":true,"target":"pSpeed","mode":"add","min":0,"max":150}],"color":"#ffb300"},{"on":true,"lo":20,"hi":100,"yLo":0.5,"yHi":0.6,"type":"peak","falloff":"instant","time":0.4,"outs":[{"on":true,"target":"shakeAmp","mode":"add","min":0,"max":10}],"color":"#29b6f6"}]}} },
    { name: "Monsternab", data: {"params":{"layers":1,"c1":"#e01f1f","c2":"#9e1515","c3":"#d32f2f","c4":"#ff5252","c5":"#ffeb3b","c6":"#fbc02d","c7":"#ffffff","c8":"#7c4dff","shape":"flat","direction":"out","style":"square","points":50,"reflect":"none","mode":"web","smooth":true,"invert":false,"hollow":false,"diameter":30,"x":0,"y":-5,"height":192,"sep":0,"rotation":0,"spectrum":"bass","delay":true,"drift":false,"rumble":100,"shakeAmp":0,"shakeFreq":60,"shakeBlur":true,"shakeBlurLen":30,"bounce":100,"spin":false,"spinSpeed":20,"glow":true,"glowType":"inner","glowBlur":36,"glowScale":50,"logoGlow":true,"fire":false,"shadow":false,"logoMode":"none","logo":"","imageSize":100,"logoBg":"#ffffff","bgMode":"color","bgImage":"","bgColor":"#171717","bgReflect":"none","bgReflectRot":0,"bgRotate":0,"bgAdjust":false,"bgBright":100,"bgContrast":100,"bgSat":100,"bgBlur":0,"bgFilter":true,"bgFilterAmt":45,"bgMove":"zoom","bgIntensity":20,"motionBlur":20,"particles":true,"pDir":"right","pReactive":true,"pCount":600,"pSize":0.6,"pSpeed":5,"pColor1":"#ffffff","pColor2":"#999999","text":"both","textY":50,"textSize":50,"textColor":"#ffffff","textFont":"display","textShadow":true},"tuning":{"engine":"cava","cNoise":0,"cGravity":0,"cMonster":1,"cWaves":0,"cAuto":false,"cSens":0.3,"cBassCut":50,"lowHz":30,"bassHz":10000,"wideHz":22000,"bands":80,"tilt":12,"floor":0,"gain":5,"curve":0.5,"contrast":0,"soft":0,"cap":0.2,"autoGain":false,"agFloor":0.05,"agTarget":1,"agFall":2,"blur":0,"attack":1,"release":1,"tension":0,"ampR":3,"delayF":4,"stepH":0.29,"stepR":0.2,"bassAttack":0.5,"bassRelease":0.12,"bounceMax":0.22,"glowAlpha":0.9},"common":{"gain":0.5,"smooth":0,"beat":1.05,"analyzer":"bank","bpo":"36","release":0,"dbFloor":30,"res":"1","fps":"0"},"response":{"adj":{"scale":1},"ranges":[{"on":true,"lo":20,"hi":180.80285935886806,"yLo":0.4224797548253537,"yHi":0.7541729849781239,"type":"avg","falloff":"instant","time":0.39,"outs":[{"on":true,"target":"pSpeed","mode":"add","min":0,"max":10}],"color":"#ffb300"}]}} },
    { name: "Lined", data: {"params":{"layers":8,"c1":"#ffffff","c2":"#9e1515","c3":"#d32f2f","c4":"#ff5252","c5":"#ffeb3b","c6":"#fbc02d","c7":"#ffffff","c8":"#7c4dff","shape":"flat","direction":"out","style":"line","points":100,"reflect":"none","mode":"combo","smooth":true,"invert":false,"hollow":false,"diameter":100,"x":0,"y":50,"height":42,"sep":100,"rotation":0,"spectrum":"bass","delay":true,"drift":false,"rumble":100,"shakeAmp":0,"shakeFreq":60,"shakeBlur":true,"shakeBlurLen":30,"bounce":100,"spin":false,"spinSpeed":20,"glow":true,"glowType":"outer","glowBlur":10,"glowScale":100,"logoGlow":true,"fire":false,"shadow":true,"logoMode":"image","logo":"","imageSize":100,"logoBg":"#ffffff","bgMode":"cover","bgImage":"","bgColor":"#292929","bgReflect":"none","bgReflectRot":0,"bgRotate":0,"bgAdjust":true,"bgBright":46,"bgContrast":106,"bgSat":10,"bgBlur":40,"bgFilter":true,"bgFilterAmt":50,"bgMove":"rumble","bgIntensity":20,"motionBlur":20,"particles":true,"pDir":"flock","pReactive":true,"pCount":600,"pSize":0.5,"pSpeed":10,"pColor1":"#ffffff","pColor2":"#787878","text":"none","textY":84,"textSize":40,"textColor":"#ffffff","textFont":"sans","textShadow":true},"tuning":{"engine":"cava","cNoise":0,"cGravity":0,"cMonster":3,"cWaves":0,"cAuto":false,"cSens":5,"cBassCut":1000,"lowHz":10,"bassHz":30,"wideHz":200,"bands":50,"tilt":0,"floor":0,"gain":5,"curve":0.5,"contrast":0,"soft":0,"cap":0.1,"autoGain":false,"agFloor":0.05,"agTarget":1,"agFall":2,"blur":5,"attack":1,"release":1,"tension":0,"ampR":3,"delayF":4,"stepH":0.29,"stepR":0.2,"bassAttack":0.5,"bassRelease":0.12,"bounceMax":0.22,"glowAlpha":0.9},"common":{"gain":0.7,"smooth":0,"beat":1.05,"analyzer":"bank","bpo":"36","release":305,"dbFloor":30,"res":"1","fps":"0"},"response":{"adj":{"scale":1},"ranges":[{"on":true,"lo":30,"hi":336,"yLo":0.5083261069688223,"yHi":0.6061867746022725,"type":"avg","falloff":"instant","time":0.4,"outs":[{"on":true,"target":"bgFilterAmt","mode":"add","min":0,"max":80},{"on":true,"target":"bgSat","mode":"add","min":0,"max":51}],"color":"#4caf50"},{"on":true,"lo":20,"hi":263.7066368008368,"yLo":0.5449511013432996,"yHi":0.8766443314960699,"type":"peak","falloff":"instant","time":0.39,"outs":[{"on":true,"target":"pSpeed","mode":"add","min":0,"max":150}],"color":"#ffb300"},{"on":true,"lo":20,"hi":100,"yLo":0.5,"yHi":0.6,"type":"peak","falloff":"instant","time":0.4,"outs":[{"on":true,"target":"shakeAmp","mode":"add","min":0,"max":5}],"color":"#29b6f6"}]}} },
  ];

  window.Visualizer.register({
    id: 'nation',
    presets: PRESETS,
    name: 'Nation Style',
    description: 'The round logo with wave layers bursting out of it, over a moving backdrop. Your song\'s cover is the logo and the backdrop unless you choose pictures.',
    context: '2d',
    params,
    tuning,
    // Its own starting Response boxes (the bass shakes and bounces it, and speeds the particles).
    responseDefaults: {"adj": {"scale": 1}, "ranges": [{"on": true, "lo": 30, "hi": 336, "yLo": 0.5083261069688223, "yHi": 0.6061867746022725, "type": "avg", "falloff": "instant", "time": 0.4, "outs": [{"on": true, "target": "bounce", "mode": "add", "min": -1, "max": 100}, {"on": true, "target": "shakeAmp", "mode": "add", "min": 0, "max": 30}], "color": "#4caf50"}, {"on": true, "lo": 20, "hi": 263.7066368008368, "yLo": 0.5449511013432996, "yHi": 0.8766443314960699, "type": "peak", "falloff": "instant", "time": 0.39, "outs": [{"on": true, "target": "pSpeed", "mode": "add", "min": 0, "max": 150}], "color": "#ffb300"}, {"on": true, "lo": 20, "hi": 100, "yLo": 0.5, "yHi": 0.6, "type": "peak", "falloff": "instant", "time": 0.4, "outs": [{"on": true, "target": "shakeAmp", "mode": "add", "min": 0, "max": 5}], "color": "#29b6f6"}], "instant": true},
    // Its own starting point for the shared Audio & display settings.
    commonDefaults: { gain: 0.7, smooth: 0, beat: 1.05, analyzer: 'bank', bpo: '36', release: 305, dbFloor: 30, res: '1', fps: '0' },
    setup(v) {
      const s = v.state;
      s.hist = []; s.histT = []; // the last spectra (newest first) and when each was (s.t), for each layer's delay
      s.prev = null; // last frame's, for smoothing over time
      s.parts = []; s.fire = [];
      s.spin = 0; s.t = 0; s.shake = [0, 0];
      s.coverUrl = null; s.coverImg = null;
      s.logoId = null; s.logoImg = null; s.bgId = null; s.bgImg = null;
      s.vid = null; s.vidSrc = '';
      s.bgKey = ''; s.bgCanvas = document.createElement('canvas');
    },
    resize(v) { v.state.bgKey = ''; },
    // The Tuning window's graph: what comes in (grey) and the wave it makes (colour), low to high.
    tuneGraph(v) {
      const g = v.state.graph;
      if (!g) return null;
      // (its frequency range: shown under the graph, its ends dragged to change it)
      const hiKey = v.params.spectrum === 'bass' ? 'bassHz' : 'wideHz';
      return { ...g, hz: { lo: v.tune.lowHz, hi: v.tune[hiKey], loKey: 'lowHz', hiKey } };
    },
    dispose(v) {
      const s = v.state;
      if (s.vid) { s.vid.pause(); s.vid.removeAttribute('src'); s.vid.load(); s.vid = null; }
      // Its own full-screen canvases (backdrop, the shaking part, the motion-blur copies): freed now.
      for (const k of Object.keys(s)) if (s[k] && s[k].tagName === 'CANVAS') { s[k].width = s[k].height = 0; s[k] = null; }
    },
    draw(v, a, p) {
      let ctx = v.ctx;
      const s = v.state, W = v.width, H = v.height, u = H / 1080;
      s.t += a.dt;
      // ---- Pictures: the song's cover, yours, the canvas loop ----
      if (a.song.cover !== s.coverUrl) {
        s.coverUrl = a.song.cover; s.coverImg = null; s.bgKey = '';
        if (s.coverUrl) { const im = new Image(); im.onload = () => { if (s.coverUrl === a.song.cover) { s.coverImg = im; s.bgKey = ''; } }; im.src = s.coverUrl; }
      }
      if (p.logo !== s.logoId) { s.logoId = p.logo; s.logoImg = null; v.image(p.logo).then((im) => { if (s.logoId === p.logo) s.logoImg = im; }); }
      if (p.bgImage !== s.bgId) { s.bgId = p.bgImage; s.bgImg = null; s.bgKey = ''; v.image(p.bgImage).then((im) => { if (s.bgId === p.bgImage) { s.bgImg = im; s.bgKey = ''; } }); }
      if (p.bgMode === 'canvas' || p.bgMode === 'video') { // (the loop: the music video's stand-in until it plays)
        const lv = document.getElementById('lp-loop'), cv = document.getElementById('lp-cover');
        const src = lv && cv && cv.classList.contains('loop') ? (lv.currentSrc || lv.getAttribute('src') || '') : '';
        if (src !== s.vidSrc) {
          s.vidSrc = src;
          if (!s.vid) { s.vid = document.createElement('video'); s.vid.muted = true; s.vid.loop = true; s.vid.playsInline = true; }
          if (src) { s.vid.src = src; s.vid.play().catch(() => {}); } else { s.vid.removeAttribute('src'); s.vid.load(); }
        }
        if (s.vid && src) { if (a.playing && s.vid.paused) s.vid.play().catch(() => {}); else if (!a.playing && !s.vid.paused) s.vid.pause(); }
      } else if (s.vid && !s.vid.paused) s.vid.pause();

      // ---- The sound ----
      const T = v.tune;
      const seg = p.reflect === 'none' ? 1 : p.reflect === '3' ? 3 : p.reflect === '4' ? 4 : 2;
      const n = Math.max(4, T.bands);
      let spec;
      if (T.engine === 'cava') {
        // CAVA-style: linear bars → gravity, noise reduction, autosens, Monstercat (visualizer-core.js).
        const hi0 = p.spectrum === 'bass' ? T.bassHz : T.wideHz;
        const bars = Float32Array.from(a.cava(n, T.lowHz, Math.max(T.lowHz * 2, hi0), T.cBassCut));
        if (!s.cava) s.cava = window.VisualizerCore.cavaFilter();
        const graw = Float32Array.from(bars, (q) => Math.min(1.1, q * s.cava.sens * T.cSens));
        s.cava.step(bars, a.dt, { noise: T.cNoise, gravity: T.cGravity, monstercat: T.cMonster, waves: T.cWaves, autosens: T.cAuto, sens: T.cSens });
        for (let i = 0; i < n; i++) bars[i] = Math.min(T.cap, bars[i] * T.agTarget / 0.8);
        if (p.invert) bars.reverse();
        // Rounded: Monstercat's slopes meet in points; a Gaussian across the bars rounds the tips and
        // irons out small ripples (Spread, set for 80 bars: the same look with any number of bands).
        spec = T.blur > 0.05 ? gauss(bars, T.blur * (n / 80), seg === 1) : bars;
        s.graph = { raw: graw, out: spec };
      } else {
      const raw = a.bins(n, T.lowHz, p.spectrum === 'bass' ? T.bassHz : T.wideHz);
      let x = new Float32Array(n);
      let top = 0;
      let mean = 0;
      for (let i = 0; i < n; i++) mean += raw[i];
      mean /= n;
      const hi = p.spectrum === 'bass' ? T.bassHz : T.wideHz, octs = Math.log2(hi / T.lowHz);
      for (let i = 0; i < n; i++) { const r0 = raw[i] + (T.tilt * ((i + 0.5) / n) * octs) / 60 - mean * T.contrast * 0.5; const y = Math.max(0, (r0 - T.floor * (1 - T.contrast * 0.5)) / (1 - T.floor)); x[i] = (y ** T.curve) * T.gain; if (x[i] > top) top = x[i]; }
      // Auto level: against the loudest of late (falling slowly), never boosting past its floor.
      s.peak = Math.max(top, (s.peak || 0) * Math.max(0, 1 - T.agFall * a.dt));
      if (T.autoGain) { const k = T.agTarget / Math.max(T.agFloor, s.peak); for (let i = 0; i < n; i++) x[i] *= k; }
      // Soft top: x(1+s)/(1+sx) keeps 0 and 1 where they are and rounds off what's in between and above.
      for (let i = 0; i < n; i++) { const q = x[i]; x[i] = Math.min(T.cap, (q * (1 + T.soft)) / (1 + T.soft * q)); }
      if (p.invert) x.reverse();
      // Spread: a Gaussian across the bands (the ends mirrored, as the reflection mirrors them).
      if (T.blur > 0.05) {
        const r = Math.ceil(T.blur * 2.5), w = [];
        let ws = 0;
        for (let j = -r; j <= r; j++) { const g = Math.exp(-(j * j) / (2 * T.blur * T.blur)); w.push(g); ws += g; }
        const y = new Float32Array(n);
        for (let i = 0; i < n; i++) {
          let acc = 0;
          for (let j = -r; j <= r; j++) {
            let q = i + j;
            if (seg === 1) q = ((q % n) + n) % n; else { if (q < 0) q = -q - 1; if (q >= n) q = 2 * n - q - 1; q = Math.max(0, Math.min(n - 1, q)); }
            acc += x[q] * w[j + r];
          }
          y[i] = acc / ws;
        }
        x = y;
      }
      // Rise and fall over time.
      if (!s.prev || s.prev.length !== n) s.prev = new Float32Array(n);
      spec = new Float32Array(n);
      const kA = 1 - (1 - T.attack) ** (a.dt * 60), kR = 1 - (1 - T.release) ** (a.dt * 60);
      for (let i = 0; i < n; i++) { const pv = s.prev[i], tv = x[i]; spec[i] = pv + (tv - pv) * (tv > pv ? kA : kR); }
      if (!p.smooth) for (let i = 0; i < n; i++) spec[i] = x[i];
      s.prev = spec;
      s.graph = { raw: Float32Array.from(raw), out: spec };
      }
      s.hist.unshift(spec);
      s.histT.unshift(s.t);
      // Kept for as long as the slowest layer looks back (in time: the same at any frame rate).
      const keepS = (MAXL * 12) / 60 + 0.1;
      let n0 = s.hist.length;
      while (n0 > 2 && s.t - s.histT[n0 - 1] > keepS) n0--;
      if (n0 > 600) n0 = 600;
      s.hist.length = n0; s.histT.length = n0;
      // The bass for bounce and rumble, smoothed the same way.
      const b0 = Math.min(1, a.bass * 1.4);
      s.bassS = (s.bassS || 0) + (b0 - (s.bassS || 0)) * (b0 > (s.bassS || 0) ? 1 - (1 - T.bassAttack) ** (a.dt * 60) : 1 - (1 - T.bassRelease) ** (a.dt * 60));
      const bass = s.bassS;

      // ---- Where the circle is ----
      const dim = Math.min(W, H);
      let cx = W / 2 + (p.x / 100) * W, cy = H / 2 + (p.y / 100) * H;
      if (p.drift) { cx += Math.sin(s.t * 0.23) * W * 0.04 + Math.sin(s.t * 0.11) * W * 0.02; cy += Math.cos(s.t * 0.19) * H * 0.03; }
      // Shake: a point wandering from one random spot to the next Frequency times a second (eased, not
      // jumping), as far as Amplitude × how much the bass is over Rumble from × Rumble.
      // (Amplitude alone sets how far: the sound doesn't move it by itself. A Response box on Shake
      // amplitude is what makes it shake with the music.)
      const shAmp = (p.rumble / 100) * p.shakeAmp * u;
      if (!s.shk) s.shk = shaker();
      s.shake = s.shk.step(a.dt, p.shakeFreq, shAmp);
      s.shHist = s.shk.hist;
      const grow = 1 + (p.bounce / 100) * bass * T.bounceMax;
      const R = (p.diameter / 100) * dim * 0.5 * grow;
      if (p.spin) s.spin += a.dt * (p.spinSpeed / 100) * 2;
      const rot = (p.rotation / 180) * Math.PI + s.spin;

      // ---- Backdrop ----
      paintBackdrop(v, s, p, a, ctx, W, H, bass);

      // ---- Particles ----
      if (p.particles && p.pCount > 0) particles(s, p, a, ctx, W, H, u, cx, cy, R);

      // ---- The circle (waves, fire, logo) on its own canvas, put down where the shake has it ----
      if (!s.fg) s.fg = document.createElement('canvas');
      if (s.fg.width !== W || s.fg.height !== H) { s.fg.width = W; s.fg.height = H; }
      const bg = ctx;
      ctx = s.fg.getContext('2d');
      ctx.clearRect(0, 0, W, H);
      // ---- The wave layers, back to front ----
      const L = Math.max(1, Math.min(MAXL, p.layers));
      const amp = (p.height / 100) * R * T.ampR;
      const sepK = p.sep / 100;
      const flat = p.shape === 'flat';
      const per = Math.max(4, Math.round(p.points / seg)); // drawn points in each reflected piece
      for (let k = L - 1; k >= 0; k--) {
        const color = p[`c${k + 1}`];
        const web = p.mode === 'web' || p.mode === 'combo';
        // Each layer behind the one in front by Delay frames at 60 fps, as a time: so the gap between
        // the layers stays the same however fast it's drawn.
        let lag = 0;
        if (p.delay && web && k) {
          const at = s.t - (k * T.delayF) / 60;
          while (lag < s.hist.length - 1 && s.histT[lag] > at) lag++;
        }
        const sp = s.hist[lag] || spec;
        let hk = 1 + k * sepK * T.stepH, rk = R * (1 + k * sepK * T.stepR);
        if (p.mode === 'stack' || p.mode === 'combo') hk = 1 + k * sepK * T.stepH * 4;
        if (p.mode === 'scale') { hk = 1 + k * sepK * T.stepH * 2.5; rk = R * (1 + k * sepK * T.stepR * 6); }
        const line = resample(sp, per, T.tension);
        const pts = flat ? flatPoints(line, seg, p, W, cx, cy, amp * hk * 1.6) : ringPoints(line, seg, p, rk, cx, cy, amp * hk, rot);
        drawLayer(ctx, pts, p, color, u, cx, cy, rk, flat, k === 0, k, T);
        if (p.fire && k === L - 1 && a.playing) emitFire(s, pts, p, a);
      }
      if (p.fire) fire(s, ctx, u, a);

      // ---- The logo ----
      if (!flat) logo(s, p, ctx, cx, cy, R, u);

      // ---- Shaken (and smeared along the shake with motion blur) ----
      ctx = bg;
      smear(s, 'fgBlur', ctx, W, H, s.shHist, p, (g, o) => g.drawImage(s.fg, o[0], o[1]));

      // ---- The song's name ----
      if (p.text !== 'none') text(a, p, ctx, W, H, u);
    },
  });

  // A Gaussian blur across the bands, sigma in bands (the ends mirrored, or wrapped round for a full circle).
  function gauss(x, sigma, wrap) {
    const n = x.length, r = Math.ceil(sigma * 2.5), w = [];
    let ws = 0;
    for (let j = -r; j <= r; j++) { const g = Math.exp(-(j * j) / (2 * sigma * sigma)); w.push(g); ws += g; }
    const y = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let acc = 0;
      for (let j = -r; j <= r; j++) {
        let q = i + j;
        if (wrap) q = ((q % n) + n) % n; else { while (q < 0 || q >= n) { if (q < 0) q = -q - 1; if (q >= n) q = 2 * n - q - 1; } }
        acc += x[q] * w[j + r];
      }
      y[i] = acc / ws;
    }
    return y;
  }
  // The bands → m points along them, on a smooth (cardinal) curve through each band.
  function resample(sp, m, tension) {
    const n = sp.length, out = new Float32Array(m), c = (1 - tension);
    for (let j = 0; j < m; j++) {
      const t = (j / Math.max(1, m - 1)) * (n - 1), i = Math.floor(t), f = t - i;
      const p0 = sp[Math.max(0, i - 1)], p1 = sp[i], p2 = sp[Math.min(n - 1, i + 1)], p3 = sp[Math.min(n - 1, i + 2)];
      const m1 = c * (p2 - p0) / 2, m2 = c * (p3 - p1) / 2;
      const f2 = f * f, f3 = f2 * f;
      out[j] = Math.max(0, (2 * f3 - 3 * f2 + 1) * p1 + (f3 - 2 * f2 + f) * m1 + (-2 * f3 + 3 * f2) * p2 + (f3 - f2) * m2);
    }
    return out;
  }
  // The circle's points: [x, y, base x, base y] for each, the spectrum laid round it (mirrored by
  // the reflection), outward or inward from radius r.
  function ringPoints(sp, seg, p, r, cx, cy, amp, rot) {
    const n = sp.length, N = n * seg, out = new Array(N);
    for (let j = 0; j < N; j++) {
      const sgi = Math.floor(j / n), i = j % n;
      const mirror = (seg === 2 && p.reflect === 'vertical') ? sgi === 1 : seg >= 3 ? sgi % 2 === 1 : false;
      const val = sp[mirror ? n - 1 - i : i];
      const th = -Math.PI / 2 + rot + (j / N) * TAU + (mirror ? TAU / N : 0);
      const d = p.direction === 'in' ? Math.max(0, r - val * amp) : r + val * amp;
      const c = Math.cos(th), sn = Math.sin(th);
      out[j] = [cx + c * d, cy + sn * d, cx + c * r, cy + sn * r];
    }
    return out;
  }
  // Flat: along a line through the centre, the spectrum laid along it by the reflection — None: once,
  // the bass on the left; Vertical: mirrored, the bass in the middle; Across: twice side by side;
  // 3-way / 4-way: that many, every other one mirrored.
  function flatPoints(sp, seg, p, W, cx, cy, amp) {
    const n = sp.length, width = W * Math.min(0.95, 0.25 + p.diameter / 80), N = n * seg, out = new Array(N);
    const dir = p.direction === 'in' ? 1 : -1;
    for (let j = 0; j < N; j++) {
      const sgi = Math.floor(j / n), i = j % n;
      const mirror = p.reflect === 'vertical' ? sgi === 0 : seg >= 3 ? sgi % 2 === 0 : false;
      const x = cx - width / 2 + (j / Math.max(1, N - 1)) * width;
      out[j] = [x, cy + dir * sp[mirror ? n - 1 - i : i] * amp, x, cy];
    }
    return out;
  }
  // A smooth path through the points (through the midpoints, closed or not).
  function curve(ctx, pts, closed) {
    const N = pts.length;
    if (!closed) { ctx.moveTo(pts[0][0], pts[0][1]); for (let j = 1; j < N - 1; j++) { const a = pts[j], b = pts[j + 1]; ctx.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); } ctx.lineTo(pts[N - 1][0], pts[N - 1][1]); return; }
    const m = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const s0 = m(pts[N - 1], pts[0]);
    ctx.moveTo(s0[0], s0[1]);
    for (let j = 0; j < N; j++) { const a = pts[j], b = pts[(j + 1) % N], mm = m(a, b); ctx.quadraticCurveTo(a[0], a[1], mm[0], mm[1]); }
    ctx.closePath();
  }
  function drawLayer(ctx, pts, p, color, u, cx, cy, r, flat, front, k, T) {
    ctx.save();
    const glowPx = (p.glowBlur / 100) * 60 * u;
    const outer = p.glow && p.glowType === 'outer' && glowPx > 0;
    if (outer) { const [cr, cg, cb] = hexRgb(color); ctx.shadowColor = `rgba(${Math.round(cr + (255 - cr) * 0.15)},${Math.round(cg + (255 - cg) * 0.15)},${Math.round(cb + (255 - cb) * 0.15)},${T ? T.glowAlpha : 0.9})`; ctx.shadowBlur = glowPx * (1 + p.glowScale / 50); }
    else if (p.shadow && front) { ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 24 * u; ctx.shadowOffsetY = 10 * u; }
    ctx.fillStyle = color; ctx.strokeStyle = color;
    const N = pts.length;
    if (p.style === 'bar' || p.style === 'square') {
      ctx.lineWidth = Math.max(1, (flat ? (pts[N - 1][0] - pts[0][0]) / N : (TAU * r) / N) * 0.62);
      ctx.lineCap = p.style === 'square' ? 'butt' : 'round';
      ctx.beginPath();
      for (const q of pts) { ctx.moveTo(q[2], q[3]); ctx.lineTo(q[0], q[1]); }
      ctx.stroke();
    } else if (p.style === 'point') {
      const rr = Math.max(1.2, 2.6 * u);
      ctx.beginPath();
      for (const q of pts) { ctx.moveTo(q[0] + rr, q[1]); ctx.arc(q[0], q[1], rr, 0, TAU); }
      ctx.fill();
    } else if (p.style === 'line') {
      ctx.lineWidth = Math.max(1.5, 3 * u); ctx.lineJoin = 'round';
      ctx.beginPath();
      if (p.smooth) curve(ctx, pts, !flat); else { ctx.moveTo(pts[0][0], pts[0][1]); for (const q of pts) ctx.lineTo(q[0], q[1]); if (!flat) ctx.closePath(); }
      ctx.stroke();
    } else {
      // Solid: filled; a hollow centre cuts the circle out of it; inward fills the ring inside.
      ctx.beginPath();
      if (p.smooth) curve(ctx, pts, !flat); else { ctx.moveTo(pts[0][0], pts[0][1]); for (const q of pts) ctx.lineTo(q[0], q[1]); if (!flat) ctx.closePath(); }
      if (flat) { ctx.lineTo(pts[N - 1][2], pts[N - 1][3]); ctx.lineTo(pts[0][2], pts[0][3]); ctx.closePath(); ctx.fill(); }
      else if (p.direction === 'in' || p.hollow) {
        const hole = p.direction === 'in' ? r : r * 0.985;
        if (p.direction === 'in') { ctx.moveTo(cx + hole, cy); ctx.arc(cx, cy, hole, 0, TAU, true); ctx.fill('evenodd'); }
        else { ctx.moveTo(cx + hole, cy); ctx.arc(cx, cy, hole, 0, TAU, true); ctx.fill('evenodd'); }
      } else ctx.fill();
      // Inner glow: the edge lit from inside.
      if (p.glow && p.glowType === 'inner' && glowPx > 0 && color.toLowerCase() !== '#000000') {
        ctx.clip('evenodd');
        ctx.shadowColor = lighten(color, 0.55); ctx.shadowBlur = glowPx; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
        ctx.lineWidth = Math.max(1, (1 + p.glowScale / 6) * u * 2);
        ctx.strokeStyle = lighten(color, 0.35);
        ctx.stroke();
      }
    }
    ctx.restore();
    void k;
  }
  function logo(s, p, ctx, cx, cy, R, u) {
    const r = R * (p.hollow ? 0 : 1);
    if (r <= 0) return;
    ctx.save();
    if (p.logoGlow) { ctx.shadowColor = lighten(p.c2 || '#ffffff', 0.2); ctx.shadowBlur = 40 * u; }
    else if (p.shadow) { ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 24 * u; ctx.shadowOffsetY = 10 * u; }
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.fillStyle = p.logoBg; ctx.fill();
    ctx.restore();
    // Nabbit: his head in black (chosen, or Your picture with none chosen).
    const nab = p.logoMode === 'nabbit' || (p.logoMode === 'image' && !p.logo);
    const ir = r * (p.imageSize / 100);
    if (nab) {
      // His head only, drawn smooth (fine enough not to show pixels: 512 px), scaled to the circle: it
      // grows and shrinks with the circle (bounce) like any logo.
      if (!s.nabImg && window.NabbitArt) { try { s.nabImg = window.NabbitArt.logo(512, '#000000'); } catch { s.nabImg = null; } }
      if (!s.nabImg || ir <= 0) return;
      ctx.save();
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      const side = ir * 2 * 0.74;
      ctx.beginPath(); ctx.arc(cx, cy, ir, 0, TAU); ctx.clip();
      ctx.drawImage(s.nabImg, cx - side / 2, cy - side / 2, side, side);
      ctx.restore();
      return;
    }
    const im = p.logoMode === 'cover' ? s.coverImg : p.logoMode === 'image' ? s.logoImg : null;
    if (!imgOk(im) || ir <= 0) return;
    ctx.save();
    if (p.logoMode === 'image') {
      // Your own logo: whole, kept in proportion (see-through PNGs stay see-through).
      const [iw, ih] = dims(im), k = (ir * 2) / Math.max(iw, ih) * 0.92;
      ctx.beginPath(); ctx.arc(cx, cy, ir, 0, TAU); ctx.clip();
      ctx.drawImage(im, cx - (iw * k) / 2, cy - (ih * k) / 2, iw * k, ih * k);
    } else {
      ctx.beginPath(); ctx.arc(cx, cy, ir, 0, TAU); ctx.clip();
      cover(ctx, im, cx - ir, cy - ir, ir * 2, ir * 2);
    }
    ctx.restore();
  }

  // ---- Shake and motion blur ----
  // A point gliding from one random spot to the next, freq times a second; step() → [x, y] (× amp),
  // .hist the latest first.
  function shaker() {
    const rnd = () => { const a0 = Math.random() * TAU, r0 = Math.sqrt(Math.random()); return [Math.cos(a0) * r0, Math.sin(a0) * r0]; };
    let from = rnd(), to = rnd(), ph = 0;
    const hist = [];
    return {
      hist,
      step(dt, freq, amp) {
        ph += dt * freq;
        while (ph >= 1) { ph -= 1; from = to; to = rnd(); }
        const e = ph * ph * (3 - 2 * ph);
        const o = [(from[0] + (to[0] - from[0]) * e) * amp, (from[1] + (to[1] - from[1]) * e) * amp];
        hist.unshift(o);
        if (hist.length > 24) hist.length = 24;
        return o;
      },
    };
  }
  // Draws something where the shake has it; with motion blur, the average of it at points along the
  // shake's last moments (all of it smeared, inside as well as its edges), else just once.
  function smear(s, key, ctx, W, H, hist, p, draw) {
    if (!p.shakeBlur || p.shakeBlurLen <= 0 || hist.length < 2) { draw(ctx, hist[0] || [0, 0]); return; }
    if (!s[key]) s[key] = document.createElement('canvas');
    const t = s[key];
    if (t.width !== W || t.height !== H) { t.width = W; t.height = H; }
    const g = t.getContext('2d');
    g.clearRect(0, 0, W, H);
    const span = Math.min(hist.length - 1, 0.5 + (p.shakeBlurLen / 100) * 8), N = 10;
    // Each copy at 1 / (its number): together, an even average of all of them.
    for (let i = 0; i < N; i++) {
      const tt = (i / (N - 1)) * span, j = Math.floor(tt), f = tt - j;
      const a0 = hist[j], a1 = hist[Math.min(hist.length - 1, j + 1)];
      g.globalAlpha = 1 / (i + 1);
      draw(g, [a0[0] + (a1[0] - a0[0]) * f, a0[1] + (a1[1] - a0[1]) * f]);
    }
    g.globalAlpha = 1;
    ctx.drawImage(t, 0, 0);
  }

  // ---- Backdrop: the picture (worked once into a canvas: reflection, turns, adjustments), moved each frame ----
  function bgSource(s, p) {
    if (p.bgMode === 'cover') return s.coverImg;
    if (p.bgMode === 'image') return s.bgImg;
    if (p.bgMode === 'canvas') return s.vid && s.vid.readyState >= 2 ? s.vid : s.coverImg;
    // The music video as it plays in the player (the same frames, in step); until there is one, the
    // song's loop, else its cover.
    if (p.bgMode === 'video') {
      const mv = window.Player && window.Player.musicVideo ? window.Player.musicVideo() : null;
      return mv || (s.vid && s.vid.readyState >= 2 ? s.vid : s.coverImg);
    }
    return null;
  }
  function renderBg(s, p, W, H, src) {
    const c = s.bgCanvas, g = c.getContext('2d');
    // A little bigger than the screen: room to move without showing an edge.
    const bw = Math.ceil(W * 1.12), bh = Math.ceil(H * 1.12);
    if (c.width !== bw || c.height !== bh) { c.width = bw; c.height = bh; }
    g.save();
    g.clearRect(0, 0, bw, bh);
    const f = [];
    if (p.bgAdjust) f.push(`brightness(${p.bgBright}%)`, `contrast(${p.bgContrast}%)`, `saturate(${p.bgSat}%)`, `blur(${(p.bgBlur * bh) / 1080}px)`);
    g.filter = f.length ? f.join(' ') : 'none';
    const tile = (x, y, w, h, flipX, flipY, turns) => {
      g.save();
      g.beginPath(); g.rect(x, y, w, h); g.clip();
      g.translate(x + w / 2, y + h / 2);
      g.scale(flipX ? -1 : 1, flipY ? -1 : 1);
      g.rotate((turns * Math.PI) / 2);
      const sw = turns % 2 ? h : w, sh = turns % 2 ? w : h;
      cover(g, src, -sw / 2, -sh / 2, sw, sh);
      g.restore();
    };
    const t = p.bgRotate, rr = p.bgReflectRot % 2;
    if (p.bgReflect === '2') {
      if (!rr) { tile(0, 0, bw / 2, bh, false, false, t); tile(bw / 2, 0, bw / 2, bh, true, false, t); } else { tile(0, 0, bw, bh / 2, false, false, t); tile(0, bh / 2, bw, bh / 2, false, true, t); }
    } else if (p.bgReflect === '4') {
      tile(0, 0, bw / 2, bh / 2, false, false, t); tile(bw / 2, 0, bw / 2, bh / 2, true, false, t);
      tile(0, bh / 2, bw / 2, bh / 2, false, true, t); tile(bw / 2, bh / 2, bw / 2, bh / 2, true, true, t);
    } else tile(0, 0, bw, bh, false, false, t);
    g.restore();
  }
  function paintBackdrop(v, s, p, a, ctx, W, H, bass) {
    const mb = Math.min(0.9, (p.motionBlur / 100) * 0.9);
    ctx.save();
    ctx.globalAlpha = 1 - mb; // what was there shows through a little: trails
    const src = bgSource(s, p);
    if ((p.bgMode === 'cover' || p.bgMode === 'image' || p.bgMode === 'canvas' || p.bgMode === 'video') && imgOk(src)) {
      const live = src.tagName === 'VIDEO';
      const key = [W, H, p.bgReflect, p.bgReflectRot, p.bgRotate, p.bgAdjust, p.bgBright, p.bgContrast, p.bgSat, p.bgBlur, p.bgMode, s.coverUrl, s.bgId].join('|');
      if (live || key !== s.bgKey) { renderBg(s, p, W, H, src); s.bgKey = live ? '' : key; }
      const c = s.bgCanvas, k = p.bgIntensity / 100;
      let z = 1, dx = 0, dy = 0;
      if (p.bgMove === 'zoom') z = 1 + bass * k * 0.12;
      else if (p.bgMove === 'rumble') {
        // Its own shake (the same frequency as the circle's), smeared the same way with motion blur.
        if (!s.bgShk) s.bgShk = shaker();
        [dx, dy] = s.bgShk.step(a.dt, p.shakeFreq, bass * bass * k * 30 * (H / 1080));
      }
      else if (p.bgMove === 'drift') { dx = Math.sin(s.t * 0.07) * W * 0.05 * k * 2; dy = Math.cos(s.t * 0.05) * H * 0.05 * k * 2; }
      const w = c.width * z, h = c.height * z;
      if (p.bgMove === 'rumble' && s.bgShk) smear(s, 'bgBlur', ctx, W, H, s.bgShk.hist, p, (g, o) => g.drawImage(c, (W - w) / 2 + o[0], (H - h) / 2 + o[1], w, h));
      else ctx.drawImage(c, (W - w) / 2 + dx, (H - h) / 2 + dy, w, h);
    } else {
      ctx.fillStyle = p.bgMode === 'color' ? p.bgColor : '#000';
      ctx.fillRect(0, 0, W, H);
    }
    ctx.restore();
    if (p.bgFilter && p.bgFilterAmt > 0) {
      const k = p.bgFilterAmt / 100;
      ctx.save();
      ctx.fillStyle = `rgba(0,0,0,${0.45 * k})`;
      ctx.fillRect(0, 0, W, H);
      const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.25, W / 2, H / 2, Math.hypot(W, H) * 0.6);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${0.85 * k})`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
  }

  // ---- Particles ----
  function particles(s, p, a, ctx, W, H, u, cx, cy, R) {
    const want = p.pCount;
    const spawn = (anywhere) => {
      const q = { x: Math.random() * W, y: Math.random() * H, z: 0.3 + Math.random() * 0.7, c: Math.random() < 0.5 ? 1 : 2, a: Math.random() * TAU, life: 0 };
      if (p.pDir === 'out' && !anywhere) { const th = Math.random() * TAU, d = R * (0.6 + Math.random() * 0.6); q.x = cx + Math.cos(th) * d; q.y = cy + Math.sin(th) * d; }
      else if (!anywhere) {
        if (p.pDir === 'right') q.x = -10; else if (p.pDir === 'left') q.x = W + 10; else if (p.pDir === 'up') q.y = H + 10; else if (p.pDir === 'down') q.y = -10;
      }
      return q;
    };
    while (s.parts.length < want) s.parts.push(spawn(true));
    if (s.parts.length > want) s.parts.length = want;
    const react = p.pReactive ? 0.25 + a.level * 2.2 + (a.beat > 0 ? 1.5 : 0) + a.bass : 1;
    s.boost = (s.boost || 0) * 0.9 + react * 0.1;
    const sp = (p.pSpeed / 100) * 260 * u * (p.pReactive ? s.boost : 1) * a.dt;
    const c1 = p.pColor1, c2 = p.pColor2;
    ctx.save();
    for (let i = 0; i < s.parts.length; i++) {
      const q = s.parts[i];
      const v = sp * q.z;
      q.life += a.dt;
      if (p.pDir === 'right') q.x += v; else if (p.pDir === 'left') q.x -= v; else if (p.pDir === 'up') q.y -= v; else if (p.pDir === 'down') q.y += v;
      else if (p.pDir === 'out') { const dx = q.x - cx, dy = q.y - cy, d = Math.hypot(dx, dy) || 1; q.x += (dx / d) * v * (0.4 + d / (W * 0.5)); q.y += (dy / d) * v * (0.4 + d / (W * 0.5)); }
      else { q.a += (Math.sin(s.t * 0.5 + q.z * 9) * 0.8 + Math.cos(q.x * 0.003 + s.t * 0.3)) * a.dt; q.x += Math.cos(q.a) * v; q.y += Math.sin(q.a) * v; }
      if (q.x < -20 || q.x > W + 20 || q.y < -20 || q.y > H + 20) { s.parts[i] = spawn(p.pDir === 'flock'); continue; }
      const fade = Math.min(1, q.life * 2);
      ctx.globalAlpha = (0.35 + q.z * 0.65) * fade;
      ctx.fillStyle = q.c === 1 ? c1 : c2;
      ctx.beginPath(); ctx.arc(q.x, q.y, p.pSize * u * (0.5 + q.z), 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  // ---- Fire: embers off the outermost wave's peaks, rising and fading ----
  function emitFire(s, pts, p, a) {
    const L = Math.max(1, Math.min(MAXL, p.layers));
    const n = Math.min(40, Math.round(pts.length * 0.12 * (0.3 + a.level * 2)));
    for (let i = 0; i < n; i++) {
      const q = pts[(Math.random() * pts.length) | 0];
      const col = p[`c${1 + ((Math.random() * L) | 0)}`];
      s.fire.push({ x: q[0], y: q[1], vx: (Math.random() - 0.5) * 30, vy: -40 - Math.random() * 120, life: 0, max: 0.5 + Math.random() * 0.7, c: col === '#000000' ? '#ff6a00' : col });
    }
    if (s.fire.length > 1500) s.fire.splice(0, s.fire.length - 1500);
  }
  function fire(s, ctx, u, a) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const keep = [];
    for (const f of s.fire) {
      f.life += a.dt;
      if (f.life >= f.max) continue;
      f.x += f.vx * a.dt * u; f.y += f.vy * a.dt * u; f.vy -= 30 * a.dt;
      const k = 1 - f.life / f.max;
      ctx.globalAlpha = k * 0.7;
      ctx.fillStyle = f.c;
      ctx.beginPath(); ctx.arc(f.x, f.y, (2 + 6 * k) * u, 0, TAU); ctx.fill();
      keep.push(f);
    }
    s.fire = keep;
    ctx.restore();
  }

  // ---- The song's name: artist (bold) over the title ----
  function text(a, p, ctx, W, H, u) {
    const artist = a.song.artist || '', title = a.song.title || '';
    const lines = p.text === 'both' ? [[artist, 700, 1], [title, 400, 0.78]] : p.text === 'title' ? [[title, 600, 1]] : [[artist, 700, 1]];
    const font = fontOf(p.textFont);
    let y = (p.textY / 100) * H;
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.fillStyle = p.textColor;
    if (p.textShadow) { ctx.shadowColor = 'rgba(0,0,0,.75)'; ctx.shadowBlur = 12 * u; ctx.shadowOffsetY = 3 * u; }
    for (const [str, weight, k] of lines) {
      if (!str) continue;
      const px = p.textSize * u * k;
      ctx.font = `${weight} ${px}px ${font}`;
      let t = str;
      while (t.length > 3 && ctx.measureText(t).width > W * 0.9) t = `${t.slice(0, -2)}…`;
      ctx.fillText(t, W / 2, y);
      y += px * 1.25;
    }
    ctx.restore();
  }
})();
