<div align="center">

# Nabbit

**Download, convert, edit and play your media, all from one window.**

A media toolbox, music player and video player for Windows 10 and 11 (64-bit).

![Nabbit](docs/screenshots/hero.png)

**[Download for Windows](https://github.com/N0lSES/Nabbit/releases/latest)** · **[Try the interface in your browser](https://n0lses.github.io/Nabbit/demo/)** · **[Guide](docs/GUIDE.md)** · **[What's new](CHANGELOG.md)**

</div>

Nabbit has three sections, switched at the top left: the **Toolbox** for downloading and editing, the **Player** for music, and **Video** for your videos, YouTube channels, films and shows.

## Install

1. Download `Nabbit.Setup.x.y.z.exe` from the [latest release](https://github.com/N0lSES/Nabbit/releases/latest) and run it. It isn't code-signed, so Windows may warn you: click **More info → Run anyway**.
2. Optional: add the browser extension to send links to Nabbit from any page. It's on [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/nabbit/); for Chrome, unzip `nabbit-chrome.zip` from the release and load it from `chrome://extensions` (Developer mode → **Load unpacked**).

Nabbit tells you when there's a new version, and one click installs it. After 0.9.0, most updates are a small download with only what changed, instead of the whole installer.

## Toolbox

- **Video Downloader:** search YouTube or paste a link, or a batch of them, then pick the format, resolution, frame rate and bitrate. It can add subtitles and chapters, and cut out sponsors with SponsorBlock.
- **Music Downloader:** find songs, albums, playlists and artists on YouTube Music, SoundCloud or Soulseek, and preview them first. Songs are saved with tags, cover art and lyrics, and sorted into Artist \ Album folders.
- **Converter:** video, audio, pictures (camera RAW, HEIC, SVG and more), PDFs and Office documents, with dozens of presets and an editor for your own. It also rips audio CDs and turns audio into MIDI.
- **Playlist Converter:** move a playlist between Spotify, Apple Music, YouTube Music, SoundCloud, Deezer and more, or start from a pasted list of songs. The result can be a playlist in your YouTube Music or SoundCloud account, one in Nabbit (your own files, or streamed), or an M3U8, CSV or text file.
- **Trimmer:** cut and split video and audio without re-encoding, with a waveform timeline and keyframe snapping.
- **Compressor:** shrink video, audio, pictures, GIFs and PDFs. Fit a video to an exact size such as 10 MB, or deep-fry it in Fun mode.
- **Audio Tools:** find a song's key and BPM, master it, split it into stems, and change its pitch and tempo.
- **Apps:** other programs from matt_404, the dev behind Nabbit:
  - **[Nabbshot](https://github.com/N0lSES/Nabbshot):** screenshots you can draw on, screen recordings and GIFs, and long pages joined into one. Send them straight to a friend, or into the Trimmer. Installs and updates from the Apps page.
  - **[Nabbed](https://github.com/N0lSES/Nabbed):** records your desktop, and saves the last 15 seconds to 5 minutes after something's happened. Scenes, sources and a mixer like OBS's, with each sound on its own track. Installs and updates from the Apps page.
  - **[Noodle](https://github.com/N0lSES/Noodle):** guitar and bass amps to play through, with a tuner and tones from TONE3000. Installs and updates from the Apps page.
  - **[Nabbit Streamtap](https://github.com/N0lSES/Nabbit-Streamtap):** a VST3 plug-in that lets Discord and OBS hear your DAW while it uses ASIO. Installs and updates from the Apps page.
  - **[Poop Deck](https://matt-404.itch.io/poop-deck):** turns your own clips into YouTube Poops. Get it from itch.io.

## Player

**Your music**

- **Your library:** artists, albums, playlists, ratings and loved songs, kept in step with your folders as they change.
- **Streaming:** YouTube Music and SoundCloud with your own account, or your own Subsonic-compatible server. Songs you already have play from your files.
- **Nabbit Home:** Listen again, On repeat, quick picks and upcoming releases, all from what you play.
- **Nabbit Holes:** a map of artists you might like, grown from your Last.fm history or from scratch.
- **What's this song?** names whatever is playing on your PC or near your microphone, with your own AudioTag, AudD or ACRCloud key.
- **Google Takeout import** for your YouTube Music playlists, library and history.

**Listening**

- **Lyrics** that fill word by word, full screen if you like, with translation and romanization.
- **Visualizers:** MilkDrop presets, and Nation Style with a logo that bursts to the beat.
- **Music videos and looping canvases** in place of the cover, lined up with your own copy of the song.
- **Sound effects and VST3 plug-ins,** an equalizer, and separate speed, pitch and stretch.
- **Crossfade and DJ mode,** several queues at once, and radio when the queue runs out.
- **Dislike songs, block artists,** and tag, skip or hide AI-made music.

## Video

- **Your videos:** Continue watching, Up next, Shows, Movies and Channels, with previews on the seek bar. Works with a mouse, the arrow keys or a controller.
- **Picture and sound:** colour controls, **ReShade .fx effects** from your own shader folder, the music player's sound effects, subtitles you can restyle and retime, a pitch control, black bars trimmed off, A-B loop, Ambient glow and a mini player.
- **YouTube channels:** follow a channel and its new uploads download on their own. There's also Watch later, recommendations and SponsorBlock.
- **Movies & TV:** browse films and shows with posters, cast, trailers, seasons and episodes, and see where to stream them. It plays your own files, or your own **Jellyfin, Emby or Plex** server.

## Friends and Discord

- **Discord status** shows what you're listening to, with your own Nabbit dancing to it.
- **Your own Discord bot,** named after you, with commands such as `/np`, `/queue` and `/lyrics`. Friends can request songs and listen together.
- **Friends:** see what they're playing, chat, send pictures and clips only they can open, share playlists and join in.
- **Your Nabbit:** dress him, give him a pet and decorate his room. Levels and loot crates are earned by using the app; nothing can be bought.
- **Share links** for your files, using Nabbit's built-in Tailscale.

## Make it yours

- **Plug-ins** can add buttons, windows, shortcuts and right-click items, restyle Nabbit, and work with your library, queue and video player. You approve what each one can do. To write one, start from the example in **Settings → Plug-ins & themes**.
- **Themes:** light, dark, Windows 11 blur, the voidsignal.exe colour presets, or your own.
- **Lights:** match your music on OpenRGB and SignalRGB devices, and show the song on SteelSeries screens.
- **Stream widget** for OBS and Streamlabs, and an **in-game overlay** for the player.
- **Windows extras:** File Explorer's right-click menu (*Open In Trimmer*, *Compress*, *Convert to*), a tray icon and global shortcuts.
- **Backup and restore** for your settings, playlists, ratings and history in one file.

## Screenshots

Taken with sample data: the films, shows, channels and music are placeholders.

| Video | Movies & TV |
|---|---|
| ![Video](docs/screenshots/video.png) | ![Movies & TV](docs/screenshots/movies-tv.png) |
| **A show's page** | **Library** |
| ![A show's page](docs/screenshots/movies-tv-show.png) | ![Library](docs/screenshots/library.png) |
| **Nabbit Holes** | **Light theme** |
| ![Nabbit Holes](docs/screenshots/nabbit-holes.png) | ![Light theme](docs/screenshots/light.png) |
| **Video Downloader** | **Music Downloader** |
| ![Video Downloader](docs/screenshots/downloader.png) | ![Music Downloader](docs/screenshots/music.png) |
| **Converter** | **Playlist Converter** |
| ![Converter](docs/screenshots/converter.png) | ![Playlist Converter](docs/screenshots/playlist-converter.png) |
| **Trimmer** | **Compressor** |
| ![Trimmer](docs/screenshots/trimmer.png) | ![Compressor](docs/screenshots/compressor.png) |
| **Audio Tools** | **Apps** |
| ![Audio Tools](docs/screenshots/audio-tools.png) | ![Apps](docs/screenshots/apps.png) |

## Run it from source

You need [Node.js](https://nodejs.org) (LTS).

```bat
git clone https://github.com/N0lSES/Nabbit.git
cd Nabbit
npm install
npm run setup     :: downloads yt-dlp, Deno (yt-dlp needs it for YouTube), ffmpeg and Ghostscript
npm start
```

`npm test` runs the tests.

### Build the installer

```bat
build.bat
```

This runs the tests, then builds these in `dist`:

- `Nabbit Setup <version>.exe`, the full installer
- `Nabbit Update <version>.exe`, the small update for people who already have a matching version
- the Firefox and Chrome extensions

Nabbit also has three optional helper programs, and runs without them. `build.bat` builds [`net-helper`](net-helper/README.md) (built-in Tailscale) if you have Go. Build [`vsthost`](vsthost/README.md) (VST3 plug-ins) and [`keyhook`](keyhook/README.md) (keyboard lighting as you type) yourself, with Visual Studio.

### Interface demo

`docs/demo/` is the real interface running on sample data, published with GitHub Pages from the `/docs` folder on `main`. After changing the interface, run `npm run demo` to rebuild it, then commit.

## License

[GPL-3.0-or-later](LICENSE). The converter engine is a JavaScript port of [File Converter](https://github.com/Th3Nekit/FileConverter) (GPL-3.0).

Nabbit also uses these, each under its own license:

- [yt-dlp](https://github.com/yt-dlp/yt-dlp) with [Deno](https://deno.com), [ffmpeg](https://ffmpeg.org) and [Ghostscript](https://www.ghostscript.com)
- [Butterchurn](https://github.com/jberg/butterchurn), [MediaPipe](https://github.com/google-ai-edge/mediapipe) and [ONNX Runtime](https://onnxruntime.ai)
- [Tailscale](https://github.com/tailscale/tailscale) and Steinberg's [VST3 SDK](https://github.com/steinbergmedia/vst3sdk)
- The Michroma, Space Mono and Silkscreen fonts (SIL Open Font License)

Film and TV details and pictures come from [TMDB](https://www.themoviedb.org). This product uses the TMDB API but is not endorsed or certified by TMDB. VST is a registered trademark of Steinberg Media Technologies GmbH.
