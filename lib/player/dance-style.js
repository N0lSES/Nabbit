// Nabbit's dance by genre (src/nabbit-pet.js): from a song's genre or tags, which way he dances.
//   headbang  metal, rock, punk …      nodding hard on every half beat, leaning in
//   bounce    hip-hop, rap, trap …     a deep bounce on every beat, shoulders side to side
//   twostep   house, techno, EDM …     stepping side to side on every beat, pumping
//   sway      lo-fi, chill, jazz, soul, acoustic …   a slow sway over the bar, no hops
//   groove    anything else (or no genre): his usual dance
// Loads as a CommonJS module (tests) and as window.NabbitDanceStyle (the page).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NabbitDanceStyle = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const RULES = [
    ['headbang', /\b(metal|metalcore|deathcore|core|hardcore|thrash|grindcore|djent|punk|grunge|rock|emo|screamo|nu.?metal)\b/i],
    ['bounce', /\b(hip.?hop|rap|trap|drill|grime|boom.?bap|phonk|crunk|g.?funk)\b/i],
    ['twostep', /\b(house|techno|edm|electro|electronic|dance|trance|disco|garage|dubstep|drum.?(and|&|n).?bass|dnb|bass|hardstyle|hyperpop|club|eurodance|breakbeat)\b/i],
    ['sway', /\b(lo.?fi|chill|chillhop|ambient|jazz|soul|r&b|rnb|neo.?soul|acoustic|folk|ballad|classical|downtempo|bossa|singer.?songwriter|slowcore|dream.?pop|shoegaze)\b/i],
  ];
  /** genre: a string, or a list of tags (the first that says something wins) → the style's name. */
  function styleOf(genre) {
    const list = Array.isArray(genre) ? genre : [genre];
    for (const g of list) {
      const s = String(g || '');
      if (!s) continue;
      for (const [name, re] of RULES) if (re.test(s)) return name;
    }
    return 'groove';
  }
  return { styleOf };
});
