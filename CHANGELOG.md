# Changelog

Each version's section is posted as its GitHub release notes (`build.bat release`, see `scripts/release.js`).

## 0.3.6

### ✨ New
- **voidsignal.exe by Lumi** now comes with Nabbit, with **10 colour presets**: pick the theme, then a preset from the new **Color preset** list beside it (Settings → Plug-ins & themes)
  - Themes can come in families: give several themes the same `"family"` and a `"preset"` name in `theme.json` and they share one entry
  - Editing a built-in theme saves your own copy
- **Lyrics button** on the play bar opens full-screen lyrics
- **Source tabs are icons** now (Home, Local Files, YouTube Music, SoundCloud, Spotify, My server, Nabbit Holes), with the name on hover; YouTube Music, SoundCloud and Spotify light up in their own colours
- The **song's name and artist** on the play bar have more room before they're cut off
- **Browser extension 0.8.0:** the new logo, the app's look in the popup and the page menus, and your accent colour

### 🎤 Full-screen lyrics
- The karaoke fill goes **word by word**, so a line that wraps fills its first row before the next
- Lyrics always sit on the left (the line alignment setting is gone)

### ⚡ Performance
- Fewer stutters when a song starts: loops, music videos, covers, waveforms and lookups run at a lower priority, loops use fewer CPU cores, and the next songs' loops wait a few seconds and are made one at a time
- The game and Performance mode checks share one look at what's running
- Less disk work while playing (the loops folder clean-up and saved music-video finds run in the background)

## 0.3.5

### 🐛 Fixes
- **Big playlists** converted to a Nabbit playlist stopped downloading at 1,000 songs: now up to 10,000
- Longer limits elsewhere too: pasted song lists, album downloads and Spotify links go up to 10,000 songs

### ✨ New
- **Playlist downloads pick up where they left off:** run the same playlist again (after a cancel, a crash, or new songs added) and the songs already downloaded are skipped

## 0.3.4

(0.3.3 was never posted: its fixes are here.)

### 🐛 Fixes
- **YouTube Music playlists** pasted into the Music Downloader are now read in full, not just the first 100 songs
- **Spotify playlists and albums** longer than 100 songs:
  - Public lists are read in full, **no sign-in needed**
  - Nabbit no longer stops reading Spotify lists after the first couple
- **Spotify Liked Songs** show again, all of them (Spotify now loads them like a playlist)
- Long Spotify lists no longer come back with songs missing (pages overlapped)

## 0.3.2

### ✨ New
- **Full-screen lyrics:** the ⛶ button on Lyrics, or press <kbd>F</kbd> in Player mode
  - Lyrics on the left, with a **karaoke fill** timed to the next line
  - The cover (or its loop) fills the right side, blurred, fading into the background
  - The song's **music video** plays blurred and darkened behind the lyrics
  - A **player** along the bottom: previous, play/pause, next, and a progress bar you can drag
  - **⚙ Customise:** text size, font, line alignment, karaoke on/off, fill colour, background (video / cover / plain), right side (cover / video / none), blur, darken, and show/hide the player
- **Album grid view** in Local Files: a grid of covers; click one for its songs, double-click to play it
- **Volume on the mini player:** a slider, mute, and the mouse wheel anywhere on the card
- **Spotify search** in the Spotify tab: songs, albums and playlists (needs your own Client ID)
- **Oneko**, a built-in plug-in: a little cat that chases your cursor (Settings → Plug-ins & themes)

### 🎮 Performance mode
- Notices games from **Steam, Epic, Riot, Xbox, GOG, EA, Ubisoft, Battle.net, Rockstar, itch and Amazon**, plus about 40 well-known games
- **"Also while these run":** pick apps that turn it on too (OBS, Blender, a browser…)
- **"…isn't a game":** stop a program from turning it on

### 🎵 Library
- The **Artists** list comes from album artist tags (featured artists left out), not from folder names
- Local Files follows your folders **live**: copy, rename or delete an album and it updates within seconds
- Handles names with characters like `!@%)*^(&`, and follows folder links and junctions (OneDrive, linked drives)

### 🐛 Fixes
- YouTube Music playlists stopped at 100 songs
- Spotify playlist and album links stopped at 100 songs
- Full-screen lyrics kept the previous song's video after switching songs
