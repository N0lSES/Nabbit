# Changelog

Each version's section is posted as its GitHub release notes (`build.bat release`, see `scripts/release.js`).

## 0.20.0

The whole app has a new look, and so do its browser extension and the other Nabbit apps.

### 🎨 The new look
- **Black and white:** color comes from your covers, videos and pictures, plus your accent color on small things like slider handles
- A pixel font that's easy to read, big titles that move, and a grainy background with dots that link up to your mouse
- New buttons, sliders, checkboxes, lists and panels everywhere, the small window and the mini player included
- **Dark by default.** The light and dark switch is at the top, next to Jobs
- Everything in the player and Video is where it was
- **Like the old look better?** Pick Classic in Settings → Look

### 🎵 Player
- **Pick the pitch engine** right beside the Pitch slider: Phase vocoder, WSOLA, Pro, Mono, Resynth or Chord
- **Chord** sings the chord of the song's key, and Resynth its key note
- **Formant slider** beside it, for the engines that can do it
- The volume meter goes past the handle when effects push the sound over 0 dB
- The MV, AI and E tags each have their own shape

### ⏩ Skipping through songs
- Skip two songs in a row and lyrics, videos, keys and the rest wait until you're 3 seconds into one
- The song you're on gets its key and BPM first

### 🐰 Around the app
- Your Nabbit and your name are at the bottom left. Click them to open Friends
- The version moved to Settings. Click it to see what's new

### 🧩 Browser extension
- The same new look

### 🔧 Fixed
- The song's key was cut off when a song had other versions
- Chord in Audio Tools could sing off-key when the note was far from the voice

## 0.13.0

The Video Downloader, redone.

### ⬇️ Video Downloader
- **One box for everything:** a link, a whole list of links, a playlist, or words to search YouTube
- **Four choices with their sizes:** Best, 1080p, Small or Sound only. Your last one is remembered
- **Choose exactly…** opens the format, resolution, frame rate and bitrate, set to the choice you had
- **For each video:** subtitles, chapters and cutting out sponsors, without changing your settings
- **Only a part:** type where it starts and ends, and only that is saved, as a file of its own
- **Playlists** open as a list to pick from, and a video that's in one can open the rest
- **Search results** download with one click, the way you downloaded last
- **Downloads** are listed at the bottom, with Play, Show in folder and Try again

### 🧩 Browser extension
- The same formats as the app, starting on the same ones (no more FLAC by default)
- Cover art, synced lyrics and only the sound of a video
- Play, add to the queue, watch later and convert a playlist, from the menu, the popup or a right-click
- YouTube and SoundCloud each remember what you picked

### 🎬 The small window
- A click on a video no longer pauses it. Space and the pause button do, and a double-click is still full screen

### 🔧 Fixed
- Best in MP4 stopped at 1080p for lists of videos and the browser extension. It's the tallest there is now
- Videos with dubs download in their own language

## 0.12.0

Double-click a song or a video in Windows, and it opens in Nabbit.

### 🎵 Opens your files
- **A small window of its own** for a song or a video, without opening the whole app. Another file you open takes its place, and Nabbit keeps playing what it was
- **Songs** show the cover, the waveform, lyrics and a level meter. Speed, stretch, pitch and effects are there too, and so is editing the details
- **Videos** open at their own size, or fill the screen if they're bigger, with subtitles, sound tracks and full screen
- **Open in Nabbit** hands the file over to the full app
- It only plays the file: nothing is looked up online, and your queue and history are left alone

### 🗂️ Make it the default
- **Settings → Opening files:** choose what Nabbit opens, and whether that's in the small window or the full app
- **Make Nabbit the default** takes every type nothing opens yet, then shows Windows' own page for the rest, with a list that ticks them off as you go

### 🎨 Covers
- Music without a cover gets a drawn one in Nabbit's style, instead of a blank square

### 🧩 Browser extension
- Firefox can ask for permission from the right-click menu
- The menu closes and switches the way it should
- It rests while Nabbit is closed
- The extension updates separately: Firefox gets it from Firefox Add-ons once it's been put there. For Chrome, get `nabbit-chrome.zip` below and load it again

### 🔧 Fixed
- Videos in `.ts` files play with their sound
- Short videos work as moving covers
- Nabbit does less while it starts

## 0.11.1

A desktop recorder to go with it.

### 🎬 Nabbed
- **New on the Apps page:** Nabbed holds on to the last 15 seconds to 5 minutes of your screen. Press Alt + F9 and what just happened is a clip
- It records too, laid out like OBS: scenes, sources, a mixer and a live picture, with the desktop, voice chat, music and your mic each on a track of their own
- Trim a clip there or in Nabbit's Trimmer, and send it to a friend

## 0.11.0

Send pictures and clips to friends, and a screenshot app to take them with.

### 💬 Friends
- **Pictures and videos in the chat:** 📎 sends one, up to 10 MB. It shows right there, with Open and 💾 to keep it. If their Nabbit is off, it goes when it's back on
- **Only your friend can open it.** Each file is locked with a key made for it alone, so the Discord channel it goes through only sees scrambled data
- Only real pictures and videos are taken, whatever the file is called. Settings → Discord bot turns it off
- (They need this version too)

### 📸 Nabbshot
- **A new program in Toolbox → Apps:** screenshots you can draw on, screen recordings, long scrolling pages, and more
- Its Send to a friend, Trim in Nabbit and Open in Nabbit hand the shot straight over

## 0.10.0

The Video section is rebuilt, videos get a proper mini player, and there's a new guitar app on the Apps page.

### 🎬 Video, rebuilt
- **Watching fills the whole window.** The title and a back arrow sit on top, the controls along the bottom, and everything fades when the mouse is still
- **Subtitles, sound track, speed, episodes and more** each have their own button. **Episodes** (E) slides in from the right, season by season
- **A short menu:** Home, Shows, Videos, Movies & TV, My list and History, with one search box for all of it
- Shows get posters and descriptions, looked up by name on TMDB (Video folders… turns it off)

### 🪟 Mini player
- **Nabbit's own small window** that stays on top, with its controls, subtitles, effects and shortcuts. The video doesn't stop on the way out or back (I)
- **Media keys** play, pause and skip your video, once one has played

### 🖤 Black bars
- **Bars that are part of the picture are trimmed off,** at the sides or above and below, and the glow fills the space. It checks the whole file first, so no picture is lost (More → Trim black bars)
- The glow keeps up with the picture

### 🎚️ Pitch
- **Higher or lower by up to an octave, with the speed kept.** Right-click the player's speed slider: Speed, Stretch, Pitch. In the video player it's in the speed menu
- It adds to Speed or Stretch, and the song's key follows it
- Scrolling on Stretch goes in semitone steps

### 🎸 Noodle
- **A new program in Toolbox → Apps:** guitar and bass amps to play through, a tuner, and tones from TONE3000

### 🔧 Fixes
- The picture could be squeezed inside its box on some PCs
- Sliders in pop-out windows fill in as you move them

## 0.9.1

New sound effects, a visualizer, and your Discord bot stays online while Nabbit is closed.

### 🎛️ Effects
- **+ Add an effect,** at the bottom of the Effects panel. An effect only takes up room once you add it, and they work on your music and in the video player
  - **Tape machine:** wobble, warmth and hiss
  - **Bitcrush:** fewer bits, a lower sample rate
  - **MP3 crunch:** a bad MP3, swirly and underwater, or a bad call. From Poop Deck, after the Maim plug-in
- Each has presets and sliders, and goes anywhere in the chain

### 🌀 Visualizers
- **Burrow:** rings of bars that dig in on the beat (press V, then pick it at the top)

### 🤖 Nabbit Bot
- **A new program in Toolbox → Apps** that keeps your Discord bot online while Nabbit is closed. It's the same bot, so there's nothing new to set up
- It answers your commands, keeps song requests until you're back, and your own `/play` opens Nabbit on your PC

### 🧩 Plug-ins
- **Plug-ins can add effects and visualizers.** One that crashes or can't keep up is turned off, with the reason, and your music plays on
- Turning one on shows what it can and can't do
- **Add a plug-in file…** for one someone sent you, and examples of an effect, a visualizer and a page to make your own from (Settings → Plug-ins & themes)

### 🎬 Movies & TV
- Server addresses work however you type them, and the newest Jellyfin is supported
- Titles are matched by name and year when your server doesn't know their ID
- Continue watching uses your server's progress and pictures

### 🔧 Fixes
- **Last.fm:** it now charges for reading your stats and loved songs. Nabbit uses its own play history where it can, and says so where it can't. Scrobbling is still free
- Songs without tags no longer get their track number as part of the artist
- MilkDrop says why when your graphics can't run it
- Security updates. This one is the full installer; small updates carry on from the next version

## 0.9.0

Music videos work again, there's a new Apps page, and the installer is about 100 MB smaller.

### 🧰 Apps
- **A new page in the Toolbox** for other programs from matt_404, the dev behind Nabbit. Each is a row that opens for what it does and how to use it
- **Nabbit Streamtap:** a VST3 plug-in that lets Discord and OBS hear your DAW while it uses ASIO. Install, update and remove it from here, see whether it's playing, and pick where it plays to
- **Poop Deck:** turns your own clips into YouTube Poops. Get it from its itch.io page

### 📦 Smaller downloads
- **The installer is about 100 MB smaller:** files Windows never used are left out
- **Small updates, from the next version on:** Nabbit downloads only what changed when it can, and the full installer when it has to. You don't have to pick

### 📋 Playlists
- **Streamed playlists are ready right away:** songs from YouTube, YouTube Music and SoundCloud keep their own links instead of being searched for. Only songs without one, like Spotify's, are looked up

### 🔧 Fixes
- **Music videos:** the Video button said "No music video" for every song, even when it had found one (since 0.7.0)
- A video found for the canvas is no longer forgotten before the Video button uses it
- The equalizer's preset list, and every other dropdown, opens in front of the window it's in
- The waveform stays put as the time next to it changes
- An error that kept repeating on the Video home page

## 0.8.0

Movies & TV in the Video section, and plug-ins that can do far more.

### 🎬 Movies & TV
- **A new page in Video** (Your videos / Movies & TV): trending, popular and top-rated films and shows with their posters, a big pick at the top, search for titles and people, and **My list**
- **Each title's page:** backdrop, poster, rating, runtime, genres to browse, cast (each with their own page), the trailer, **More like this**, and where to stream, rent or buy it where you live
- **Seasons and episodes** with pictures: what you've watched, where you are, and ▶ Carry on
- **Plays what you have:** your own files (matched by name), or your own **Jellyfin, Emby or Plex** server, played in Nabbit's player and marked played on the server too
- No key or sign-up needed: the details come from TMDB, through Nabbit's own server

### 🧩 Plug-ins
- **Much more they can do,** each asked for and approved when you turn a plug-in on:
  - buttons on the play bar and video bar, items in a song's right-click menu, keyboard shortcuts, dialogs, and windows of their own (with forms, or a canvas to draw on)
  - their own look for Nabbit (CSS), your library and playlists, seeking, volume and your queue, the video player, the music's spectrum and beat, and opening and saving files you pick
- **Their own settings,** under them in Settings → Plug-ins & themes
- Plug-ins can talk to each other
- The full list is in the example plug-in (Settings → Plug-ins & themes → Add the example)

## 0.7.0

A whole new Video section, with ReShade effects, YouTube channels you follow and recommendations. Plus your own Discord bot, friends, and a room for your Nabbit.

### 🎬 Video
- **A video player for your own files:** plays almost anything (repacked or converted as it plays when it has to), with seek-bar previews, screenshots, and it remembers where you were in each video
- **A home page:** Continue watching, Up next, Recently added, Shows, Movies and Channels, search, sort, Hide watched, 🎲 Surprise me, and By folder. Works with the arrow keys and a controller
- **Subtitles** drawn over the picture, with their look and timing; downloads can fetch subtitles in your languages
- **Colour and effects:** brightness, contrast, saturation, warmth, sharpness and more, plus **ReShade .fx effects** from your own shader folder
- **The music player's sound effects** work on videos too, and so do **VST plugins**
- **A-B loop** (straight into the Trimmer), speed and Stretch, Fit, Ambient glow and a **mini player**
- The settings menu, sorted into Sound and subtitles, Picture, Playing and This video

### ▶️ YouTube
- **Follow channels:** their new uploads download on their own, with how many to keep, Shorts or not, and quality per channel. **Import your subscriptions** to pick from
- **Watch later:** from the browser extension's ⏱ button, its right-click menu, or a card; cleared after the days you choose
- **Recommended for you** from your YouTube home feed (signed in), or, without signing in, **More from channels you watch** and **Because you watched…**. Click to download and it plays when ready
- **SponsorBlock:** sponsor segments marked on the seek bar and skipped (or a Skip button)
- **About this video:** the description with clickable timestamps, Open on YouTube at this moment, Copy link
- Watched downloads can go to the Recycle Bin after a while (off unless you turn it on)

### 🤖 Your own Discord bot
- **Named after you** ("Matt's Nabbit", say): set up from Settings → Music → Sharing → Discord bot. Nabbit names it, gives it your Nabbit's look and registers its commands
- **Slash commands:** /np, /play, /queue, /skip, /lyrics, /recap, /similar, /whatsthis (Song ID) and more. Commands that change your music only work for you
- **Song requests** from friends pop up as a card: Play next, Add to the queue, or No
- **Listen together:** /join a friend's Nabbit and play the same songs from your own files or services, with /voteskip and a shared queue. Their Nabbits stand on your play bar
- **/setup** gets a server ready for Nabbits

### 👥 Friends
- **Friends** beside the logo: what they're playing, their level, top artists this week and shared playlists, with Join and Request a song
- **Chat** with friends' Nabbits: messages, songs and reactions
- **Nabbit's room:** a little 3D room to decorate, with furniture from loot crates. The light follows your clock; friends can visit
- **Right-click your Nabbit** for a quick menu of his settings

## 0.6.0

Nabbit learns what's playing, keeps your stuff safe, and the Player gets a lot smarter about what comes next. Plus a new Settings window.

### 🎧 What's this song?
- **Song identification:** the wave button in the search bar listens to this PC (any app) or your microphone and names the song, with your own AudioTag, AudD or ACRCloud key (AudioTag has a free monthly allowance)
- **Keep listening:** for radio and long mixes. Checks every few minutes and builds a timed tracklist you can save as a playlist or copy
- **Add to playlist** straight from the result, and a global shortcut that works from any app

### ▶️ Playing next
- **Radio when the queue ends** (on by default), or **stop after** this song or this album
- **Crossfade** on its own, without DJ mode (2–12 s). It can bring the next song in where it gets loud or at its first lyrics, and leaves albums gapless
- **Multiple queues** as tabs in Up next, with "Add to queue ▸" to pick one, and drag songs to reorder
- **Play next / Add to queue for whole albums and playlists** from their right-click menus
- **Ctrl+Z** undoes queue changes: adding, removing, moving, even closing the player
- **Picks up where you left off:** your last song is there the moment Nabbit opens, and Play continues it instead of starting a new queue
- **Quick picks** on Nabbit Home, with **Down the hole** and **Go deeper**

### 🚫 Less of what you don't want
- **Dislike** a song or **block an artist** (featured artists too): skipped, and hidden from search and recommendations
- **AI music blocker:** songs and artists on Zoundhub's list get an AI tag. Tag, skip or hide them; "Not AI" takes the tag off an artist

### ⌨️ Control
- **Your own global shortcuts** that work in games and with Nabbit in the tray
- **Media keys** no longer double-fire; press play/pause twice to show or hide Nabbit
- **Number keys** jump through the song. **Shift + < / >** for Stretch (faster or slower, same pitch); right-click the slider to switch between Speed and Stretch
- **Hover the edge** of a song to remove it or play it next

### 🎤 Lyrics
- **Per-song timing** (− / +) when lyrics run early or late
- **Translate with your own service:** DeepL or LibreTranslate, with Google still the free default
- **Full-screen lyrics glow** with the colours of the canvas or video

### ✨ Look
- **Glow:** the cover, music video or canvas lights up the panel around it (Soft or Strong)
- **The canvas fades** smoothly into the panel
- **Sync tag** while a music video lines up with your song. Hover it for how it matched, or try another video
- **A bolder oscilloscope**

### ⚙️ Settings, rebuilt
- **A window over everything**, the app blurred behind it. It no longer jumps you to the Toolbox
- **4 categories** of short outlined lists; big sections open as their own page
- **Search** highlights the exact setting
- **New tags** on what's new, with "Mark all as read"
- **Start page:** where you left off, or any Player tab or Toolbox tool

### 💾 Backup & restore
- **One file** with your settings, playlists, ratings, history, queues, themes and more. Saved passwords and keys aren't in it
- **Automatic backups** every day, week or month; the newest 5 are kept
- **Restore all or just some parts.** What's there now is backed up first

### 📋 Library & playlists
- **Never played** and **Not played in a year** lists in Local Files
- **Playlist Converter:** "Check these" to fix unsure or missing matches by hand, and an unfinished conversion picks up where it stopped. The song list (which wasn't showing) shows again
- **Loved** has all your loved songs in one place
- The playlist dropdown works for local files too

### 🔧 Fixes
- Discord status no longer lags behind the song
- "Starting…" no longer gets stuck on a song that's already loaded
- The Nation visualizer's wave layers stay in time
- The mini library docks beside lyrics and the visualizer, and scrolls
- Double-clicking the speed slider resets the key and BPM too
- SoundCloud's 2,000 limit raised
- The update splash only shows after an update

## 0.5.0

Nabbit gets its own Tailscale, your own account, and SoundCloud that works both ways. Plus a cleaner Player.

### 🔗 Remote access and better share links
- **Nabbit's own Tailscale:** turn on Settings → Remote access and sign in once in your browser. Share links then work without the Tailscale app
- **Big videos play in Discord:** Discord's quick check gets a small copy sized to your upload, and its player gets the original (or a 75 MB copy of anything over 80 MB), so long videos embed and still look sharp
- **Your own control server:** point Remote access at a Headscale server if you'd rather not use Tailscale's

### 👤 Your Nabbit account
- **One username and password** for Nabbit on this PC, and your Soulseek login too. A new name becomes a Soulseek account the first time it signs in
- **Connect your stuff:** one click each for Remote access, YouTube Music, SoundCloud and Spotify
- **Change your password** (on Soulseek too) and an optional **lock** that asks for it when Nabbit starts (Settings → Account)

### ☁️ SoundCloud, both ways
- **Like, repost and comment** from Nabbit, done through the browser extension on soundcloud.com. Needs extension 0.9.0
- **Your SoundCloud likes are in Loved,** and songs you unlike there leave it. ♥ in Nabbit likes them on SoundCloud
- **Waveforms in the Feed,** with timed comments along them as the song plays. Click to play from any point
- **Your whole Library:** all of your likes, playlists, albums, history and who you follow, not just the first page

### 📋 Playlists
- **Add to Nabbit:** keep any album or playlist from YouTube Music, SoundCloud, Spotify or your server as one of your playlists, cover included. Its cover stays in step with the original
- **Playlist manager** (Manage, next to New): every playlist of yours on every platform, to add or update in one go
- **Streamed playlist** in the Playlist Converter: a playlist that streams every song, without using your files
- **Play on hover,** and the title, artist and album in each row are links

### 🎛️ A cleaner Player
- **One search bar on top** (Ctrl+K) searches your library, YouTube Music, SoundCloud and more, or takes a pasted link
- **Now playing / Lyrics / Up next** tabs in the right panel, with the speed slider under them. Lyrics fill the panel, and Up next shows more as you scroll
- **Every song list looks the same:** right-aligned numbers, the same rows and covers, and a play button on hover
- **Cover pictures:** the ◂ ▸ arrows for a song's other pictures show when you click the cover
- **The original look** carried through to the newer parts: menus, search, editors and dialogs

## 0.4.0

A big one: your music folder sorts itself, the converter is all there (and then some), and the Video Downloader is a search bar now.

### 📁 A tidy music folder
- **Artist \ Album:** downloaded songs are filed into `Music\Nabbit\Music\Artist\Album (Year)\` from their tags, with the album cover beside them. Songs that aren't on an album go straight into their artist's folder
- **The album artist decides:** compilations go under *Various Artists*, so an album always stays one album
- **Downloaded playlists** are also listed in `Playlists\<name>.m3u8`
- **Tidy up:** sorts the songs you already have the same way, showing you the list before anything moves. Your loves, ratings, play counts and playlists follow the songs (Settings → Downloads)
- **Your library starts from Nabbit's music folder,** not the whole Music folder

### 🎵 Songs come out right
- **Real track numbers** from the song's album, instead of every song being track 1
- **A plain YouTube video downloaded as music** ("Artist - Song (Official Audio)") gets the album version's details from YouTube Music: title, artists, album, year, track and cover
- **Edit details → Find track number(s):** fixes songs you already have
- **Right-click a song:** now has Song, Album and Artist sections. Download the whole album, find it on Soulseek, view the featured artists, and add to a playlist from a searchable list
- **Find on Soulseek** opens the song with *Soulseek · lossless FLAC* picked
- **Clearer downloads:** *Download MP3 (320 kbps) (Re-encoded)* says exactly what you'll get. High quality now means MP3 320 by default

### 🎬 Video Downloader
- **Search YouTube** right from the link box, with results as a grid of videos
- **SponsorBlock:** cut out or mark sponsors, intros, reminders to subscribe and more
- **Chapters** embedded in the video, **pauses between downloads** for long batches, **your own yt-dlp and FFmpeg**
- **Links you copy** are offered when you come back to Nabbit
- **A link to a video in a playlist:** get the video, or the whole playlist in Batch (your choice)

### 🔄 Converter
- **A preset editor:** File Converter's settings window, with every setting, range and file name tag
- **ImageMagick for pictures:** camera RAW photos, SVG, GIMP files, HEIC and JPEG XL convert too. Fetched the first time you convert a picture
- **Rip audio CDs:** convert CD tracks with any audio preset, named and tagged from MusicBrainz, with the album cover
- **A conversion window** showing each file's progress and time left
- **Conversions at once** and **copy the results to the clipboard** (Settings → Converter)

### ✨ Also new
- **MilkDrop:** you can stand in front of the visualizer, with your webcam's background swapped for the visuals
- **Music videos** stay in sync with streamed songs
- **The player says what it's streaming:** format, bitrate and sample rate
- **Full-screen lyrics** pick the right side automatically, so covers and videos don't overlap
- **The paw cursor** wears your Nabbit's fur colour
- **The accent follows the album art** by default now

### 🐛 Fixes
- The Video Downloader and Music Downloader no longer cancel each other's lookups
- Two conversions at once could write to the same file name
- Discord: no more "(paused)", and the status clears after 5 minutes paused
- Spotify Liked Songs now says why it can't load, instead of failing silently
- Built on Electron 45, with a year of Chromium security fixes

## 0.3.12

After seeing how people use the app, it's clear most of you stream music more than you download it to your library. So streaming has been overhauled for seamless playback.

### ⚡ Faster starts
- **Plays while it downloads:** songs start as soon as their beginning arrives, instead of waiting for the whole file
- **Looked up before you press play:** the songs on screen, the one you're pointing at and the top search results, so the one you pick is usually ready (Settings → Streaming → *Look up songs on screen ahead*)
- **A faster yt-dlp:** Nabbit fetches yt-dlp's unpacked Windows build and keeps it up to date, so every lookup starts quicker
- **Your own files first:** songs you already have play from your library, with nothing looked up
- **Fixed** songs being refused by YouTube ("the site answered 403"): Nabbit now waits out YouTube's short pre-play wait properly, timed by YouTube's clock

### 👀 Always know what's happening
- **While a song loads,** the cover says what it's doing: looking it up, YouTube's wait (counted down), downloading
- **Every song list** shows where each song stands: saved on this PC, ready to play, or a file in your library
- **Explicit songs** are marked with an **E**, from YouTube Music, Spotify, SoundCloud and your own files' tags

### 🎤 Better listening
- **Word-by-word lyrics:** the line being sung fills word by word in the Lyrics panel too, exactly on time for lyrics timed by word
- **Translation and romanization:** the **文A** button puts each line's translation or its Latin-letter spelling under it
- **Music videos** skip their non-music intros, skits and outros (from SponsorBlock; Settings → Streaming)
- **Optional:** the accent colour follows the album art of the song playing (Settings → Appearance)

### ☁ SoundCloud and YouTube Music
- **The SoundCloud tab, redesigned:** Home, Feed and Library along the top, search, and your profile's menu (Likes, Playlists). The feed shows who posted or reposted what
- **Google Takeout import:** your YouTube Music playlists, library and listening history (Settings → Streaming → Google Takeout)

### 📚 Mini library
- Opens in the right-hand panel, sorted by **folder**, with album covers and album or folder sections
- Click a song to play it; **◎** jumps to the song playing, which is highlighted with bouncing bars

### 🆕 What's new
- After an update, this window shows what changed (click the version number to see it again)

### 🐛 Fixes
- Album covers missing in the mini library, the visualizer and the mini player
- An error flooding the console while songs downloaded
- Icons piling up on long song titles
- Discord: the song's time bar corrected for a PC clock that's off, and status problems written to the video log
- Cover loops can be turned off (Settings → Streaming); DJ mode is marked as under construction

## 0.3.11

### 🪟 Pop-out windows
- **Visualizer, lyrics and mini library** in windows of their own, to keep on another screen (Pop out in the visualizer, ⧉ in full-screen lyrics and the mini library). Same player underneath: nothing plays twice, your keys still work
- **Mini library** pulls up from the play bar (its new button, or **L**): search, sort, double-click to play, right-click for Play next / Add to queue

### 🎬 Music videos
- **In step with your file:** the music video's sound is matched to your song, so a different intro, a skit in the middle or a cut-down edit still lines up. Parts the video hasn't are marked on the waveform
- **Nation Style backdrop:** a new **Music video** mode, the video as it plays
- Click **Finding… / Video %** to stop and go back to the cover

### ⚡ Smoother
- **Fixed a slowdown:** opening and closing the visualizer left audio analysers running, so the app got slower each time
- **F11** for full screen, anywhere
- **Double-click the speed %** to type an exact speed
- The volume slider no longer gets squeezed, and in smaller windows the play controls move left to give the progress bar room

### 🛡 YouTube's "not a bot" check
- When YouTube blocks the connection, the player stops and says what to do, instead of skipping through the queue (which made the block last longer); nothing is fetched ahead for 15 minutes
- **Optional:** Settings → Streaming → *Use my YouTube sign-in when YouTube asks to check I'm not a bot* tries once more as you (signed in to YouTube Music in Nabbit or from your browser through the extension)
- Songs that can't stream are now written to the video log too (Ctrl+click the Video button)

### 🐛 Fixes
- Right-click menus (the speaker's Play through, …) open over full-screen lyrics and the visualizer

## 0.3.10

### 🎚 DJ mode, rebuilt
- **Simpler, and all on Speed:** each song plays at its own Speed (−7 to +5 semitones) like a turntable, so a mix wanders through pitches. Every change shows on the Speed slider
- **Beats held:** before each crossfade the playing song's Speed glides (up to 8 %) until its beats meet the next song's, then the next one comes in on the beat
- **Keeps the keys fitting** (optional), with small shifts more often than big ones
- Still skips long intros and outros, and plays next what goes best when shuffling
- **No more conflicts:** DJ mode no longer uses the pitch shifter, the Effects time shaper or lyrics lookups, and doesn't reshuffle your queue. Move Speed yourself at any time; the next mix starts from there

### 🌌 Visualizers
- **Built-in Nation Style presets:** Hype, Monsternab and Lined
- **Copy presets** (Tuning): all your saved presets as text
- Nation Style: **Reflection** now works on the Flat shape, and Style has **Round bar** and **Square bar**
- **Full screen** works (it did nothing with window blur on), for full-screen lyrics too
- Nabbit and his pet stay out of the visualizer, and the play bar no longer leaves a black strip when it hides

### 🐛 Fixes
- Scrolling on the speed slider in the visualizer or full-screen lyrics no longer changes the volume too

## 0.3.9

### 🌌 Visualizers
- **A visualizer on the play bar** (or press **V**): the whole window drawn to the music, with the play bar along the bottom
- **MilkDrop:** the classic Winamp presets, every pack, played by Butterchurn, with a searchable preset list. N / Shift+N to change, or let them change by themselves on big beats. Your edits to a preset are kept
- **Nation Style:** the round logo with waves bursting out of it to the music, a moving backdrop, particles, shake with motion blur, and Nabbit's head or any picture as the logo
- **Parameters, Tuning and Response panels:** change everything live; Response sets which sounds (kicks, bass, a range of Hz) drive which effects
- **Presets:** save your settings and switch between them from the top bar
- The speed slider, Effects and DJ panels all work over the visualizer and full-screen lyrics

### 🐰 Levels, loot crates and pets
- **XP and levels** (Settings → Nabbit): earned by listening, using the Toolbox, coming back each day and milestones
- **Every level brings a loot crate** that unlocks a cosmetic or a **pet** you don't have yet. Earned only: nothing can be bought
- **Pets** follow Nabbit around, each walking, hopping, crawling, floating or flying. Their art is an AI-generated placeholder for now
- **Discord shows Nabbit dancing** to what you play, in his genre's dance and at the song's tempo, and asleep when you pause
- **Stream widget** (Settings → Stream widget): your Nabbit as an OBS / Streamlabs browser source, dancing in time with the beat, with his pet and the song's name

### ✨ New
- **Find a new cover:** right-click a cover or a song → Find a new cover…, from iTunes, Deezer, MusicBrainz, YouTube Music, SoundCloud and Google, or your own picture. It goes into the song, or the whole album and its folder
- **All of a song's pictures:** back covers, booklets and discs in the file or the album's folder get ◂ ▸ on the cover; double-click for a gallery
- **Samples:** what the playing song samples and what samples it, from MusicBrainz (under Related)
- **Coming soon** on Nabbit Home: announced releases from your top artists and the ones you **watch** (Watch in the artist panel), with a notification when one is announced and the day it's out
- **In-game overlay** (Settings → Playback): a shortcut (Alt+Shift+N) brings the player up over your game, no alt-tab needed
- **Playlist Sync:** a playlist you made on YouTube Music or SoundCloud keeps up with the songs you add or remove here
- **Full-screen lyrics** open straight at the line being sung, and the canvas keeps moving behind them

### ⚡ Faster, and less data
- **Songs fetched ahead:** the next 2 (was 10), downloaded at a limited speed so they never take the whole connection. Both are in Settings → Streaming. With **Data saver** on: the next song only, at 500 KB/s at most
- Cover loops: the next one made ahead (was 2), and the videos of only 2 more looked up (was 10)
- YouTube Music lookups are kept, so a song played again doesn't look itself up again
- The Discord badge is sent only once it settles, not on every tempo change
- **No more stutter while "Reading tags":** the library is no longer reloaded every 25 songs, files that can't be read aren't read again on every scan, and covers or lyrics saved next to your songs don't start a scan

### 🐛 Fixes
- The left end of the seek bar can be clicked again
- Spotify lists show what was read before at once, and update when they're read again

## 0.3.8

### 🎵 Batch downloads
- **Batch works with every source:** with YouTube Music or SoundCloud chosen, each song is found and saved as its original stream, and albums come down whole
- **Soulseek batch:**
  - **Spotify playlists in full**, not just the first 100 songs, and your **Liked Songs** too
  - **Albums grabbed at once:** songs from the same album share one search
  - **Songs you already have are skipped** (Local Files), and repeats in the list are searched once
  - **High-quality fallbacks:** your chosen quality (FLAC) first, then MP3/AAC at 256 kbps or more, then YouTube Music's original stream
  - **Safer from search bans:** fewer searches per minute, the limit kept across restarts, at most 3 searches a song, and a short break if Soulseek stops answering
  - The panel shows how many searches it'll take, and how long

### ✨ New
- **voidsignal.exe light mode:** all 10 presets get a pastel version when Nabbit is set to Light (thanks, Kairyafoxxo!)
- **Full-screen lyrics use the real play bar**, with every control (heart, rating, shuffle, repeat, queue, effects, volume)

### 🐛 Fixes
- The mini player now shows Nabbit's new clothes
- Merged pull requests now make it into the installer of the next release

## 0.3.7

### 🐰 Nabbit's wardrobe
- **Fur colour:** a new row in Settings → Nabbit (cream, tan, brown, greys, pastels, or any colour)
- New pixel-art clothes: **hoodie, cap, backwards cap, beanie and glasses**, all in your clothes colour
- Clothes no longer have a coloured outline, and neck pieces sit over his outfit
- Removed: party hat, flower, heart glasses, visor, bell collar and overalls
- Ready for **unlockable cosmetics**: a catalog of approved items, worn once unlocked
- Your Discord picture follows all of it

### ✨ New
- **Download your Spotify Liked Songs:** Download… on Liked Songs now works (each song is found on YouTube Music or Soulseek)
- **One Nabbit folder** is added to Local Files automatically, and follows the folder you choose
- Errors now say **"Dagnabbit!"**
- Themes made with AI say so: an **✦ AI-made** tag and note (voidsignal.exe has it)

### 🐛 Fixes
- **Compressor and File Converter failing on some PCs:**
  - Errors now show the real reason instead of "Conversion failed!"
  - If the converter's ffmpeg is blocked or can't run, Nabbit tries its own ffmpeg instead
  - "Fit to a size" works with user names in other languages
- Option boxes in Settings (Discord, Where results go …) no longer stretch across the page
- Oneko now credits Kenji Gotoh's original Neko art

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
