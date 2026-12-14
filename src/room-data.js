// Nabbit's room furniture (nabbit-room.js draws it; main.js reads this list for what a loot crate can
// give). starter: yours from the start; the rest come from loot crates (xp.js), by rarity.
// Floor pieces: footprint w × d tiles (56 px each) and boxes [x, y, z, w, d, h, colour] in px from the
// piece's corner, its front toward +y (the room, unturned). glow: lit (brighter at night); beat: bounces to
// the music; screen: lights up while music plays; flat: lies under things (a rug).
// Wall pieces (wall: true): w tiles along a wall, drawn by kind: window (the sky, by your clock), clock
// (the time), poster (the cover of what's playing).
(function (items) {
  if (typeof module !== 'undefined' && module.exports) module.exports = items;
  if (typeof window !== 'undefined') window.NABBIT_ROOM_ITEMS = items;
})((() => {
  const W = '#a8794e', WD = '#7a5236', WH = '#f2efe9', DK = '#2a2733';
  return {
    bed: { name: 'Bed', starter: true, w: 2, d: 3, boxes: [[4, 4, 0, 104, 160, 26, W], [8, 8, 26, 96, 152, 14, WH], [8, 60, 40, 96, 100, 6, '#6c8fd6'], [24, 14, 40, 60, 30, 12, WH], [4, 4, 0, 104, 10, 64, WD]] },
    rug: { name: 'Rug', starter: true, w: 3, d: 2, boxes: [[6, 6, 0, 156, 100, 2, '#c75c5c']], flat: true },
    lamp: { name: 'Lamp', starter: true, w: 1, d: 1, boxes: [[20, 20, 0, 16, 16, 6, DK], [25, 25, 6, 6, 6, 78, DK], [12, 12, 84, 32, 32, 26, '#ffe9a8']], glow: true },
    plant: { name: 'Plant', starter: true, w: 1, d: 1, boxes: [[14, 14, 0, 28, 28, 26, '#b5653c'], [8, 8, 26, 40, 40, 34, '#4f9a4f'], [16, 16, 60, 24, 24, 16, '#63b363']] },
    window: { name: 'Window', starter: true, wall: true, w: 2, kind: 'window' },
    speaker: { name: 'Speaker', rarity: 'common', w: 1, d: 1, boxes: [[8, 10, 0, 40, 36, 92, DK], [14, 46, 54, 28, 2, 28, '#55505f'], [18, 46, 16, 20, 2, 20, '#55505f']], beat: true },
    clock: { name: 'Wall clock', rarity: 'common', wall: true, w: 1, kind: 'clock' },
    poster: { name: 'Album poster', rarity: 'common', wall: true, w: 1, kind: 'poster' },
    chair: { name: 'Chair', rarity: 'common', w: 1, d: 1, boxes: [[10, 10, 0, 6, 6, 32, WD], [40, 10, 0, 6, 6, 32, WD], [10, 40, 0, 6, 6, 32, WD], [40, 40, 0, 6, 6, 32, WD], [8, 8, 32, 40, 40, 6, W], [8, 40, 38, 40, 6, 40, W]] },
    desk: { name: 'Desk', rarity: 'common', w: 2, d: 1, boxes: [[4, 6, 0, 8, 44, 54, W], [100, 6, 0, 8, 44, 54, W], [2, 4, 54, 108, 48, 8, W]] },
    tv: { name: 'TV', rarity: 'rare', w: 2, d: 1, boxes: [[6, 10, 0, 100, 34, 34, WD], [14, 24, 34, 84, 10, 54, DK], [18, 34, 38, 76, 2, 46, '#3a6ea5']], screen: true },
    shelf: { name: 'Record shelf', rarity: 'rare', w: 2, d: 1, boxes: [[4, 16, 0, 104, 30, 110, WD], [10, 46, 8, 92, 2, 30, '#c75c5c'], [10, 46, 44, 92, 2, 30, '#6c8fd6'], [10, 46, 80, 92, 2, 24, '#e0b84a']] },
    sofa: { name: 'Sofa', rarity: 'rare', w: 3, d: 1, boxes: [[4, 6, 0, 160, 46, 22, '#6a4c8c'], [4, 6, 22, 160, 14, 34, '#7b5aa0'], [4, 6, 22, 14, 46, 20, '#7b5aa0'], [150, 6, 22, 14, 46, 20, '#7b5aa0'], [18, 20, 22, 132, 30, 8, '#8d6bb3']] },
    turntable: { name: 'Record player', rarity: 'epic', w: 1, d: 1, boxes: [[6, 10, 0, 44, 36, 40, W], [8, 12, 40, 40, 32, 8, DK], [16, 16, 48, 24, 24, 2, '#111111']] },
  };
})());
