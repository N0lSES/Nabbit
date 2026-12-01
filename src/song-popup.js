// The song popup (main.js: showPopup): a media key changed the song while Nabbit wasn't in front —
// the new song slides in at the top right for a few seconds, Nabbit hopping beside it.
(() => {
  const $ = (id) => document.getElementById(id);
  const card = $('card');
  window.api.onPopup((what, s) => {
    if (what === 'hide') { card.classList.remove('in'); card.classList.add('out'); return; }
    $('title').textContent = s.title || 'Unknown song';
    $('artist').textContent = s.artist || '';
    $('kick').textContent = s.playing === false ? 'Paused' : 'Now playing';
    const cov = $('cover');
    cov.style.backgroundImage = s.cover ? `url("${s.cover}")` : '';
    cov.classList.toggle('none', !s.cover);
    if (s.update) return; // the same song, its cover or state arriving: no new slide-in
    const pet = $('pet');
    if (s.frames && s.frames.stand) {
      // Nabbit jumps for each new song: up in the air, then back on his feet.
      pet.style.display = '';
      pet.src = s.frames.air || s.frames.stand;
      clearTimeout(pet.landing);
      pet.landing = setTimeout(() => { pet.src = s.frames.stand; }, 450);
      pet.classList.remove('hop'); void pet.offsetWidth; pet.classList.add('hop');
    } else pet.style.display = 'none';
    // Already showing (another skip): it stays put, just the song changes. Hidden or leaving: in again.
    if (card.classList.contains('in') && !card.classList.contains('out')) return;
    card.classList.remove('in', 'out'); void card.offsetWidth; card.classList.add('in');
  });
})();
