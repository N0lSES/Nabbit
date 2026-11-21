# Nabbit — Master Roadmap Prompt

> Paste everything below the line into your AI coding assistant at the start of a session. Then say **"Start Phase N"**, or **"Continue Phase N, task X"**.

---

## Role

You are a senior Electron + Node.js engineer helping me build **Nabbit**, a Windows-first desktop media toolbox. Work one phase at a time. Don't start the next phase until I confirm the current one is done.

## Product

Nabbit is a fast, clean, offline-friendly media toolbox with four core tools:

1. **Video Downloader**: download video or audio from a URL with yt-dlp
2. **File Converter**: convert video, audio, images, PDFs and Office documents with Nabbit's own engine, a JavaScript port of [File Converter 2.3 CustomVer](https://github.com/Th3Nekit/FileConverter) (C#/WPF, GPL-3.0)
3. **Trimmer**: cut a clip from a video or audio file, either fast (stream copy) or frame-accurate
4. **Compressor**: shrink videos by quality preset, by max resolution, or to a target file size

All four share one **job queue** with progress, cancel, logs and "Show in folder".

## Current state (Phase 0, already done)

- Project lives in `F:\Apps\DL`
- Electron with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, and a `preload.js` bridge exposing `window.api`
- `main.js` holds the job runner (spawns ffmpeg or yt-dlp, parses progress, sends IPC events) and one builder function per tool
- ffmpeg and ffprobe come from `ffmpeg-static` and `ffprobe-static`. yt-dlp is downloaded into `bin/` by `npm run setup`
- **Converter = Nabbit's own engine in `converter/`, ported from File Converter's C# source:**
  - `presets.default.json`: 68 presets imported from File Converter's Settings.default.xml by `scripts/import-presets.js`. CD/DVD ripping presets are dropped. User presets live in `<userData>/presets.json`
  - `ffmpeg-args.js`: port of ConversionJob_FFMPEG(.Converters).cs. Same codecs, quality tables, scale/rotate filters, NVENC/AMF, custom commands. Arguments are arrays, never shell strings
  - `image.js` and `pdf.js`: port of the ImageMagick, Ico and Gif jobs, using ffmpeg instead of Magick.NET. Includes a minimal JPEG→PDF writer. PDF pages are rendered with Ghostscript
  - `office-to-pdf.ps1`: port of the Word/Excel/PowerPoint jobs (COM automation through PowerShell, with busy-retry logic). Unpacked from asar
  - `index.js` and `paths.js`: ConversionJobFactory routing, output name templates (`(p)(f)`, `(n:i)` and so on), unique names (also across parallel jobs), timestamps copied from the input, archive/delete post-actions (delete goes to the Recycle Bin), cleanup of partial outputs on failure
  - Engines: `npm run setup` downloads File Converter's ffmpeg 8.0.1 and Ghostscript 10.02.1 (pinned commit) into `vendor/engines/`. Everything else uses ffmpeg-static
  - Job runner in main.js: multi-step jobs with mapped progress, status text, cancel, a queue limited to a few parallel conversions, one job per file
  - Tests: `npm test` (node:test) checks the port against File Converter's logic. `build.bat` runs them before building
  - **License:** Nabbit is GPL-3.0-or-later because the converter is a derivative of File Converter. Keep the attribution headers in `converter/` files
- **Downloader:** a search bar (URL + clear + Search) runs `yt-dlp -J` and shows a card: thumbnail, title, uploader, duration · views · likes · dislikes (Return YouTube Dislike API, with the required attribution link), date Mon DD, YYYY, resolution · fps · bitrate, source site. Then format + folder + Download. Formatting lives in `downloader/info.js` (tested). Download options: a video row (Format → Resolution → FPS → Bitrate) and an audio row (Format → Sample rate → Bitrate), cascading from yt-dlp's format list via `downloader/formats.js` (tested, loaded by both Node and the window). Format lists are grouped Original / Remux (lossless) / Convert (re-encode). Remux uses `-f v+a --merge-output-format` or an ffmpeg stream copy; Convert runs the Converter engine with its default preset. Downloads with a post step use a temporary filename (read back via `--print-to-file after_move:filepath`) so existing files are never deleted. Estimated sizes, a tech line that follows the selection, `-f video+audio` with an auto merge container, and size-weighted progress across the two parts
- **Music Downloader** tab: an audio-only mode of the Downloader panel (`data-mode="music"`). Each mode saves and restores its own state.
  - Search: `downloader/ytmusic.js` POSTs to `music.youtube.com/youtubei/v1/search` (WEB_REMIX client, section `params` as in yt-dlp) and parses every musicResponsiveListItemRenderer by run page types (artist / album) and text patterns (duration, year, song count). Fallback: `yt-dlp -J --flat-playlist` on `music.youtube.com/search?q=…#section`, which only has links and song titles. Album view details are filled from the search row when yt-dlp's playlist data lacks them. If YouTube changes the client version, update `CLIENT.clientVersion`
  - Albums and playlists: track list with checkboxes, then the `album` job (`--yes-playlist --playlist-items`), a format for all tracks (Remux, Convert, Original), quality, and Folder or Zip (`downloader/music.js` writes the zip itself)
  - Tags: `--embed-metadata` plus `--parse-metadata` for track `n/total`, disc, album and album artist. Files are named "Artist - Title" (singles) or "NN - Title" in an "Artist - Album" folder
  - Cover art: `--write-thumbnail --convert-thumbnails jpg` to a temp folder, square-cropped and embedded with ffmpeg (attached picture, or METADATA_BLOCK_PICTURE for OGG/Opus)
  - Lyrics: LRCLIB `/api/get`, falling back to `/api/search` (±3 s). Sent sequentially with 300 ms gaps, a User-Agent, and Retry-After honoured. Saved as `.lrc` and embedded as a tag
  - Do NOT add downloaders that bypass paid streaming services (e.g. Qobuz/Tidal/Deezer rippers that use extracted app secrets or shared account tokens)
- Shortcuts: Ctrl+R/F5 reloads the window, or restarts the app when main-process files changed (mtime snapshot at startup). Ctrl+Shift+R always restarts. F12 opens devtools in dev. The default menu is removed
- Plain HTML/CSS/JS UI: sidebar, four panels, shared job list
- electron-builder configured for a Windows NSIS installer

## Rules for every phase

- **Security:** never enable `nodeIntegration`. Every renderer→main call goes through `preload.js`. Validate all IPC input in main. Always spawn with an argument array, never a shell string. Put `--` before user-supplied URLs.
- **Code style:** small, readable modules. No framework unless a phase calls for one. Comment the "why", not the "what".
- **Tests:** each phase ends with a manual test checklist I can follow, plus unit tests for pure logic such as argument builders and time parsing.
- **Output format for each task:** (1) what you're changing and why, (2) the full contents of each new or changed file, or a precise diff, (3) how to test it.
- **Ask before** adding a dependency, changing the folder structure, or doing anything that touches user files destructively.
- Keep the README and this roadmap's "Current state" section up to date at the end of each phase.

---

## Phase 1: Solid foundation

Goal: the four tools work reliably for everyday files.

1. Split `main.js` into `main/` modules: `window.js`, `ipc.js`, `jobs.js`, `binaries.js`, `tools/{download,convert,trim,compress}.js`
2. Add IPC input validation (paths exist, formats are on an allowlist, numbers are in range)
3. Show friendly error messages (missing yt-dlp, unsupported codec, disk full, network error), with raw logs behind a "Details" toggle
4. Drag-and-drop files onto any panel
5. Remember settings between sessions (last output folder, last format, last quality) in a JSON file in `app.getPath('userData')`
6. Global output-folder setting plus a per-tool override
7. Unit tests (Vitest or `node:test`) for the argument builders and the time and bitrate helpers

**Done when:** each tool succeeds on 5 sample files with no crashes, and errors are readable.

## Phase 2: Better UX

Goal: it feels like a polished app.

1. Job queue upgrades: run up to N jobs at once (a setting), pause or resume pending jobs, retry, clear finished, show ETA and speed
2. Converter: a preset editor UI to replace hand-editing `presets.json`. Port File Converter's preset settings panel (quality sliders, scale, rotation, bitrate, output name template, post-conversion action) and validate templates like PresetNode.cs does
3. Downloader: an option to convert on download (e.g. audio → MP3, or a fixed container), and remember the last chosen video/audio format
4. Trimmer: a timeline scrubber with draggable in/out handles, keyboard shortcuts (I/O to set points, Space to play), and a thumbnail strip
5. Converter: show input file info (codec, resolution, bitrate, size) from ffprobe, and an estimated output size
6. Compressor: show estimated output size before starting, and a before/after comparison when finished
7. Toast notifications plus a native OS notification when a job finishes while the app is unfocused
8. Light and dark themes, with system as the default

**Done when:** I can queue 10 mixed jobs, walk away, and come back to all of them done.

## Phase 3: Power features

1. Downloader: playlists for the Video Downloader (choose all or a range), subtitles, and a cookies-from-browser option for sites I'm signed in to
2. Converter: support the inputs not ported yet. SVG (render through Chromium in a hidden window), camera RAW (look for a bundled decoder), and audio CD / DVD extraction (only if a maintainable approach exists)
3. Hardware encoding: auto-detect NVENC, QuickSync or AMF (the converter currently has a manual choice) and offer it in the compressor too, falling back to the CPU if the encoder fails
4. Trimmer: multiple segments (cut several ranges and join them, or export them separately), plus crop and rotate
5. Compressor: two-pass encoding for accurate target size, and "Discord 10MB" / "Email 25MB" quick presets
6. Watch folder: auto-process files dropped into a chosen folder with a chosen preset

## Phase 4: Packaging and updates

1. App icon, NSIS installer branding, Start Menu shortcut, file associations (right-click → "Open with Nabbit")
2. Auto-update for the app with `electron-updater` from GitHub Releases
3. Auto-update for yt-dlp in-app (`yt-dlp -U`, or re-download), checked weekly. Converter engines (ffmpeg, Ghostscript) stay pinned and update only through Nabbit releases
4. Crash and error log file plus a "Copy diagnostics" button
5. Code-signing plan (document the options and costs). Optional portable `.exe` build
6. First-run check that the engines in `vendor/engines` are present and run (`ffmpeg -version`, `gswin64c -v`), with a clear fix if not
7. About / licenses page. Nabbit is GPL-3.0-or-later (converter derived from File Converter by Adrien Allard and Th3Nekit), ffmpeg is GPL-3.0, Ghostscript is AGPL-3.0, yt-dlp is Unlicense. Link the source code of each, as the GPL requires

**Done when:** a fresh Windows PC can install, run, and update Nabbit with no manual steps.

## Phase 5: Stretch ideas (pick and choose)

- Audio tools: normalize loudness, extract audio, remove silence
- Image tools: batch resize or convert images (sharp)
- Screen recorder
- Command palette (Ctrl+K) to jump to any tool or preset
- CLI mode: `nabbit convert input.mov --to mp4`
- Localization (i18n)
- macOS and Linux builds

---

## How to start

Reply with:

1. A short summary of your understanding of the project and the current state
2. Any questions or risks you see for the requested phase
3. A task-by-task plan for that phase, then wait for my "go"
