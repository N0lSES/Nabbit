// Reads the Spotify web player's own answers (what it loads to show your home, your library and a
// playlist's songs) for the names of your playlists, mixes and albums and their songs. It looks for
// anything with a Spotify address and a name anywhere in the answer, rather than at fixed places, so
// Spotify reshuffling its answers doesn't stop it. Only for Nabbit's Spotify tab, when you've turned
// "Sync from the Spotify web player" on in Nabbit. (Also loaded by Nabbit's tests.)
(function (root) {
  const URI = /^spotify:(track|album|playlist):([A-Za-z0-9]{10,40})$/;
  const txt = (x) => (typeof x === 'string' ? x : x && typeof x.text === 'string' ? x.text : '');
  const imgOf = (o) => {
    const lists = [o.images && o.images.items && o.images.items[0] && o.images.items[0].sources, o.coverArt && o.coverArt.sources,
      o.albumOfTrack && o.albumOfTrack.coverArt && o.albumOfTrack.coverArt.sources, Array.isArray(o.images) ? o.images : null];
    for (const l of lists) {
      if (!Array.isArray(l) || !l.length) continue;
      const good = l.filter((s) => s && typeof s.url === 'string');
      if (!good.length) continue;
      const sized = good.filter((s) => s.width);
      return (sized.length ? sized.sort((a, b) => Math.abs(a.width - 300) - Math.abs(b.width - 300))[0] : good[0]).url;
    }
    return null;
  };
  const artistsOf = (o) => {
    const a = (o.artists && (o.artists.items || o.artists)) || (o.firstArtist && o.firstArtist.items) || [];
    return (Array.isArray(a) ? a : []).map((x) => (x && ((x.profile && x.profile.name) || x.name)) || '').filter(Boolean);
  };
  const ms = (o) => {
    const d = (o.trackDuration && o.trackDuration.totalMilliseconds) || (o.duration && o.duration.totalMilliseconds) || o.duration_ms;
    return d ? Math.round(Number(d) / 1000) : null;
  };
  /**
   * One answer → { lists: [{ uri, type, title, thumbnail, owner, artist, shelf, library }], tracks: { <container>: { items, total } } }.
   * op: the request's name (fetchPlaylist, libraryV3, home…); vars: its variables (uri, offset).
   */
  function walk(json, op = '', vars = {}) {
    const lists = new Map();
    const tracks = {};
    const library = /library/i.test(op) && !/tracks/i.test(op);
    const likedOp = /librarytracks|fetchlibrarytracks|collection/i.test(op);
    const pageUri = vars && typeof vars.uri === 'string' && /^spotify:(playlist|album):/.test(vars.uri) ? vars.uri : null;
    const seen = new Set();
    const visit = (o, shelf, box, depth) => {
      if (!o || typeof o !== 'object' || depth > 40 || seen.has(o)) return;
      seen.add(o);
      if (Array.isArray(o)) { for (const x of o) visit(x, shelf, box, depth + 1); return; }
      // A shelf on the home page: its name for what's in it.
      const title = txt(o.data && o.data.title) || (o.sectionItems ? txt(o.title) : '');
      if (title && (o.sectionItems || (o.data && o.data.__typename && /Section/i.test(o.data.__typename)))) shelf = title;
      const m = typeof o.uri === 'string' ? URI.exec(o.uri) : null;
      const name = typeof o.name === 'string' ? o.name : '';
      if (m && name) {
        if (m[1] === 'track') {
          const into = box || (likedOp ? 'liked' : pageUri);
          if (into) {
            if (!tracks[into]) tracks[into] = { items: [], total: null };
            tracks[into].items.push({ uri: o.uri, title: name, artists: artistsOf(o), album: (o.albumOfTrack && o.albumOfTrack.name) || (o.album && o.album.name) || '',
              thumbnail: imgOf(o), duration: ms(o) });
          }
          return; // nothing more inside a song
        }
        const owner = (o.ownerV2 && o.ownerV2.data && o.ownerV2.data.name) || (o.owner && (o.owner.name || o.owner.display_name)) || '';
        if (!lists.has(o.uri)) lists.set(o.uri, { uri: o.uri, type: m[1], title: name, thumbnail: imgOf(o), owner, artist: m[1] === 'album' ? artistsOf(o).join(', ') : '', shelf: library ? '' : shelf, library });
        // The songs inside it are its own (a playlist page's answer has the playlist, then its songs).
        if (o.content || o.tracks || o.tracksV2) box = o.uri;
      }
      if (box && typeof o.totalCount === 'number' && (o.items || o.content)) { if (!tracks[box]) tracks[box] = { items: [], total: null }; tracks[box].total = o.totalCount; }
      if (!box && typeof o.totalCount === 'number' && Array.isArray(o.items)) {
        const into = likedOp ? 'liked' : pageUri;
        if (into) { if (!tracks[into]) tracks[into] = { items: [], total: null }; tracks[into].total = o.totalCount; }
      }
      for (const k of Object.keys(o)) if (o[k] && typeof o[k] === 'object') visit(o[k], shelf, box, depth + 1);
    };
    visit(json, '', null, 0);
    return { lists: [...lists.values()], tracks };
  }
  const api = { walk };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NabbitSpotifyWalk = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
