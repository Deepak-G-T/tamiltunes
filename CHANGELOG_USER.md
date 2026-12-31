# TamilTunes Release Notes

## 1.0.86

### Tamil & Tanglish Lyrics Switcher
- Added deterministic Tamil-to-Tanglish transliteration preserving long vowels, consonant clusters, line breaks, and verse structure without altering original Tamil lyrics
- Added persistent தமிழ் / Tanglish / English switcher inside the Lyrics tab (saved across restarts)
- Supports synchronized line highlighting and word-level karaoke sync in both Tamil and Tanglish modes
- Shows an honest unavailable state when no verified English translation exists (never fabricates lyrics)

## 1.0.85

### Performance & Background Stability
- Memoized SongCard and its version sorting to cut unnecessary re-renders across Home and Library lists
- Enabled async image decoding on CoverImage and FeaturedHero and eliminated cascading image error-reset renders
- Paused the Featured Hero carousel timer while the app is backgrounded or screen-locked to save battery
- Normalized GET request deduplication keys so equivalent parameter orders share one in-flight request
- Cleaned up dev notification timer leaks in NativeMediaControls

## 1.0.84

### Cleaner Recommendations & Faster Home Refresh
- Upgraded Home feed cache to clear stale pre-filter recommendations automatically without affecting login, playlists, or favourites
- Automatically refreshes stale Home recommendations when resuming the app or reconnecting online
- Benefits from server-side filtering that removes short clips and trending-version snippets while keeping full-length original songs

## 1.0.83

### Android Update Experience & Smart Notifications
- Improved in-app download progress with downloaded/total size, checksum verification status, and cancel control
- Added quiet, deduplicated update notifications that never interrupt active playback and open the update sheet when tapped
- Added local Update History in Profile showing installed version, latest version, last check, release notes, and recent status
- Preserved strict APK package, version, downgrade, and signing certificate verification before install
- Preserved validated manifest download URLs for production in-app downloads

## 1.0.82

### Hardened Auto-Updater
- Backend-first production version checks via `/api/app/version` with strict manifest validation
- Non-dismissible update sheet for mandatory updates
- Package ID, version code, and signing certificate verification before Android install

## 1.0.81

### Session & Connection Recovery
- Fixed authentication session startup timeout
- Added Retry and Continue to Login recovery
- Fixed persistent server connection banner
- Bounded cold-start retry duration
- Added duplicate GET request prevention
- Added automatic Home Feed refresh after recovery
- Added Speed Dial refresh after recovery
- Preserved cached content during backend outages

## 1.0.80

### Dual-Channel App Update System
- Separated production and staging Android app update channels with explicit build-time identification
- Added Retry action, loading feedback, and concurrent request deduplication for Check for Updates
- Added clearer error messages so failed or offline checks never show false up-to-date status
- Added truthful staging artifact download notice in Update Now
- Included previous song-specific album artwork and playlist import improvements

## 1.0.79

### Staging Updates, Artwork & Playlist Import
- Added staging-aware Check for Updates
- Added Update Now action for staging APK downloads
- Improved update error handling
- Included song-specific album artwork resolution and stale artwork transition fixes
- Included playlist import metadata matching, duplicate handling, Tamil-only filtering, and batch retry improvements

## 1.0.78

### Artwork & Playlist Import Improvements
- Improved song-specific album artwork resolution and prevented compilation, radio, playlist, or artist covers from appearing as track artwork
- Fixed stale artwork during track transitions across the mini-player, desktop player, full-screen player, and queue restoration
- Improved playlist import metadata matching, preferring original soundtrack releases over compilation albums
- Added duplicate track handling options, optional playlist description, and Tamil-only import filtering to reject confirmed non-Tamil songs
- Added retry support for failed import batches and detailed imported, skipped, duplicate, and unavailable counts

## 1.0.77

### Playback Queue & YouTube Improvements
- Fixed repeated upcoming song playback during track transitions and crossfade
- Added Spotify-style queue management with unique queue entry tracking, Play Next priority, Shuffle, and Repeat fixes
- Improved queue persistence, schema migration, and unavailable track skipping
- Added YouTube playback provider selection in Settings with TamilTune Embedded YouTube by default and optional ReVanced/YouTube handover

## 1.0.76

### Playlist Import Fixes
- Fixed CSV playlist file selection on Android devices
- Fixed CSV files containing YouTube or Spotify links being blocked from importing
- Added support for UTF-8 BOM CSV exports and YouTube Takeout CSV headers

## 1.0.75

### Dynamic Home & Recommendations
- Added automatic Home sections including Made for You, Discover Weekly, Trending Now, New Tamil Releases, and Recommended Playlists
- Added personalized song ranking based on listening history, favorites, composers, and time of day
- Added daily and weekly recommendation rotation in Indian Standard Time
- Added Play all, Shuffle, Show all, last updated indicator, and independent section retry on Home
- Preserved active music playback during pull-to-refresh and scroll restoration

## 1.0.74

### Layout and Accessibility Improvements
- Improved Android screen fitting across portrait and landscape viewports
- Fixed overlapping top and bottom controls under Android status and navigation bars
- Improved mini player and bottom navigation positioning
- Improved playlist import dialog and review layouts
- Improved accessibility and scrolling on smaller screens and larger font settings
- Improved YouTube Music playlist matching

## 1.0.73

### Playlist Import Improvements
- Improved YouTube Music playlist importing with more accurate Tamil song matching
- Better recognition of movie names, title tracks, and alternate song spellings
- Reduced incorrect duplicate detection
- Improved protection against incorrect language versions, remixes, and recordings from different movies
- Review suggested recordings and manually select the correct song before importing
- Search for missing songs directly during playlist import

### Improved Mobile Experience
- Redesigned the playlist import screen for smaller devices
- Improved song title, artist, and album visibility
- Added clearer recording selection cards
- Corrected YouTube Music and Spotify source links
- Improved scrolling and import controls
- Improved visibility of skipped and unavailable tracks

### Fixes and Reliability
- Fixed inaccurate manually skipped-song counts
- Improved playlist import confirmation summaries
- Improved repeat-import duplicate prevention
- Improved compatibility when importing into existing playlists

## 1.0.70
- Redesigned song cards with charcoal/red fallback artwork, smooth hover zoom, and non-overlapping inline Video badges
- Fixed Favourite button clipping on narrow mobile Home shelves while keeping full 44px touch targets
- Upgraded Search with a responsive 10-card loading skeleton grid and a one-tap Reset filters button
- Added inline New Playlist creation from Library and Browse & Search Songs CTA for empty playlists
- Added playlist header artwork, in-app Delete playlist confirmation modal, and inline error alerts
- Improved Home refresh, category pills, and playlist controls with 44px touch targets and screen-reader labels

## 1.0.69
- Upgraded Android media notification with TamilTune red branding, album/movie subtext, and rich MediaSession metadata
- Reused a single MediaSession and notification across track changes to prevent duplicate notifications and flicker
- Fixed stale album artwork on song changes and added a TamilTune launcher icon fallback when artwork is missing
- Added accessible control labels (Previous, Pause/Play, Next) for TalkBack and made paused notifications dismissible
- Added headphone/Bluetooth play-pause toggle handling and TamilTune red/charcoal styling for the notification permission prompt

## 1.0.68
- Improved song metadata and credits with accurate singer, music director, and lyricist separation
- Fixed movie and album identification for film soundtracks and standalone singles
- Improved long song title display across the Now Playing screen and mini-player
- Added verified official-label credit enrichment and source attribution in Song Info
- Kept player and Song Info metadata consistent across the mini-player, full-screen player, and lock-screen controls
- Bug fixes and reliability improvements

## 1.0.67
- Added unified song credits and a Song Info sheet with clickable singer and music director search
- Added Data Saver on mobile data and Low / Normal / High stream quality preferences in Settings
- Added "Report a problem" song reporting and improved accessibility (screen-reader labels, keyboard focus, 44px targets, font scaling)
- Added faster player gestures: double-tap artwork to seek, swipe artwork to skip tracks, seek-bar time preview, and long-press Next for queue

## 1.0.66
- Added native Android microphone permission prompt and SpeechRecognizer support for Voice Search in the APK

## 1.0.65
- Added Tamil and English voice search with live transcription, editable query review, and quick-search mic access
- Refined the charcoal and red player layout, fixed audio title clipping, and prevented YouTube controls from overlapping the video HUD

## 1.0.64
- Added an intelligent Dynamic Theme Engine with 8 mood atmospheres (Romantic, Party, Chill, Nature, Folk, Rock, Sad, Classical)
- Added Auto / Artwork / Manual theme mode, intensity slider, and background animation controls in Settings and the player menu

## 1.0.62
- Made Big Artwork (clean full-size square album cover, Apple Music / Spotify style) the default Now Playing view, keeping Vinyl Stage, Cassette Deck, and Classic available in Player style

## 1.0.61
- Refined the Vinyl Stage micro-grooves, sleeve spacing, title marquee fade, artist spacing, and themed mini-player equalizer

## 1.0.60
- Added Vinyl Stage and Cassette Deck Now Playing styles alongside Classic, switchable from the player menu or Settings
- Upgraded the Now Playing desktop layout and progress bar with larger readable time labels and an attached visualizer

## 1.0.59
- Added a dynamic song theme that adapts player colors, backgrounds, and controls from each track's artwork
- Added a Reduce effects setting to pause visualizer and ambient background effects when saving battery

## 1.0.58
- Expanded the full-screen player with an 18-bar spectrum visualizer and radiating cover ripple rings while playing

## 1.0.57
- Added animated music visualizer bars and a pulsing cover-color halo around the artwork in the full-screen player

## 1.0.56
- Enhanced FullScreenPlayer with dual-layer drifting ambient album-art glow and frosted control panel on desktop

## 1.0.55
- Upgraded the FullScreenPlayer ambient background with layered radial color glow, richer album blur, and contrast vignette

## 1.0.54
- Fixed Vercel frontend build and published responsive 2-column player, VLC fullscreen video controls, playback speed, and notification improvements

## 1.0.50
- Added VLC-style fullscreen video controls (-10s/+10s, Fit/Fill/Zoom scaling, speed, and lock) inside the fullscreen video player

## 1.0.49
- Improved lock-screen notification reliability and added a notification settings shortcut
- Added playback speed control (0.75x–1.5x), faster queue pre-buffering, and VLC-style video controls (-10s/+10s, aspect, lock)

## 1.0.48
- Fixed touch swipe undo and drag-to-reorder reliability in the mobile queue sheet

## 1.0.47
- Added A-Z / Recently added sort toggles in Playlists and Favourite Songs, plus filter tabs in Playlist Import
- Added automatic YouTube fallback when an audio stream fails or when Tamil dubs are missing from JioSaavn

## 1.0.46
- Songs inside playlists are now shown and played in alphabetical order

## 1.0.45
- Added volume control on the mobile full-screen player and improved player bar fitting
- Playlist import now sorts matched songs alphabetically before importing

## 1.0.44
- Search now supports Telugu, Hindi, Malayalam, Kannada, English, and non-Latin scripts with language filter chips
- Added a Languages setting for autoplay, Daily Mixes, Home shelves, and Speed dial fallbacks

## 1.0.43
- Library now shows Your Playlists alongside Liked Songs
- Playlist import now saves all matched songs (up to 500) instead of capping at 40

## 1.0.42
- Fixed the next song pausing in the background due to audio focus conflict

## 1.0.41
- Fixed background playback stopping when moving to the next song

## 1.0.40
- Improved search to find Tamil songs across Tanglish spellings, Tamil script, and compilation albums
- Search now shows unavailable songs greyed out, lets you view other versions, and adds a "Can't find a song?" button

## 1.0.39
- Fixed playback stopping or skipping songs when the screen is locked
- Music now pauses properly for calls and other apps, and lock-screen controls update immediately
- Added "Copy playback log" in Settings for easier troubleshooting

## 1.0.38
- Remove songs from your playlists using the "..." menu on phone and web
- Better playlist import matching that picks the right album and original song

## 1.0.37
- Import playlists from your Library by pasting songs, uploading a CSV, or using a Spotify export file
- Review matched songs before saving and download any unmatched list as plain text
- Scrollable release notes in the update sheet with action buttons always visible
- Shows "Install again" after opening the installer and hides errors when you cancel
