# Changelog

Each version's section is posted as its GitHub release notes (`build.bat release`, see `scripts/release.js`).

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
