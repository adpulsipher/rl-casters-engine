# RL Casters Engine

Live, broadcast-style commentary for Rocket League, built for
RL Career Hub career mode but working in any match. The casters listen to
Rocket League's Stats API and talk over the game the way an RLCS broadcast does: who's on the ball,
passes, clears, 50/50s, kickoffs and pressure, then colour and stories (form, stats, momentum) when
play calms down, a breakdown over every goal replay, and the result at the end.

The voice comes from a **voice pack**: tens of thousands of short lines pre-recorded in one cloned
voice (your own) with the cloud studio in `studio/`. Nothing is generated while you play, so lines
start instantly and cost no CPU or GPU. Without a pack, the casters fall back to live text-to-speech.

## Download

Get **RL Career Casters Setup** from the [latest release](https://github.com/adpulsipher/rl-casters-engine/releases/latest)
and run it. It installs the casters (no admin needed), adds Start menu shortcuts and an uninstaller,
and can download public voice packs for you. Prefer no installer? The release zip has the same
files: unzip it anywhere and start `RL Career Casters.exe`. The "Source code" files GitHub adds to
every release are only for changing the code.

## What makes it sound like a caster

- **On time.** Goals and saves cut straight in, fading out whatever is playing. A smaller call that
  can't start within about a second is dropped instead of said late. With the ball near a goal, only
  short lines are allowed to start.
- **Broadcast pace.** It talks about 60-70% of live play, and the longest silence in a typical match
  is about 4 seconds. The `chatter` setting turns it down (`quiet`, `sparse`) or up (`chatty`).
- **Commentary, not a stream of calls** (2.5). Quick calls of the play share one budget (about one
  every 4 seconds), so in calm play the analyst gets real room, and a goal or a big save cuts in over
  them at the next pause between words. Once a game is decided they drift off to the standings, the
  season, the bracket and the series. `sim/pacing.js` measures it: on the sample series, short calls
  went from 64% to 47% of the lines and analysis from 25% to 41% of the air.
- **Never three times.** No line is said more than twice in a match; when nothing fresh fits, a
  repeat is used rather than silence.
- **Only true calls.** The Stats API doesn't say where the cars are or where a shot went, so the
  engine doesn't guess at "just wide!" or "on the break!" (tested, those guesses were wrong 65-80% of
  the time); the woodwork is called from the game's own event. Stories are re-checked when they're
  said: "Blue need a goal" only while Blue are behind.
- **Knows the season.** With RL Career Hub it reads your save (read-only) for team names, the
  series score, form, the table and season stats.
- **Two casters, two packs** (2.5). `playByPlayPack` and `analystPack` give each seat its own voice
  (a pack, or the live voices); each caster only says what their own pack recorded (`SeatVoices`
  in `app/pack.js`). Packs carry the language they're recorded in. With two voices that can each say
  any line (a one-voice pack or the live voices), both call the game (`twoCasters: "both"`): the
  director gives each line a seat, a 2-4 line stretch at a time, handed over at breaks in play
  (`Director.seat`), and a cut-in becomes the other caster talking over the first, whose line trails
  off under them (`OVER` in `app/player.js`, `Speaker.speak`).
- **LAN events** (2.5). At RL Career Hub's Worlds and Majors (or an event in a city) a second layer
  on the audio stream roars on goals, scaled by what the goal means, and dips under the casters
  (`app/crowd.js`, sounds in `app/crowd`: not in git, they ship in the exe; `tools/make_crowd.py` cuts
  them from the Pixabay recording credited below); the casters get the arena's
  reverb, a convolution with a generated arena impulse response (`app/room/arena.wav` from
  `tools/make_reverb.py`, `REVERB` in `app/player.js`). `--lan` calls any match as one.
- **The live voice keeps up** (2.5). Pocket makes a line in a second or two, so in play the library
  prefers lines already made and makes two more of each kind it's asked for; a quick call that isn't
  made is left out, and only goals, the welcome and the result wait for theirs. Once the players are
  known it makes a goal and a save call for each, and the score lines for both teams; the first-run
  background job starts with a round of welcomes, kickoffs, goals, saves and results. Background
  renders step aside for anything more urgent. `sim/simulate.js --pack live --render 1400` plays a match
  against a voice that slow (over 10 matches: 1345 lines skipped before this, 64 now, and every goal called on time).
- **Settings without Notepad** (2.5). `--settings` opens a Windows window (`app/settings-ui.ps1`, run
  by Windows PowerShell) that talks JSON to `app/settings.js`: seats, language, crowd, combining
  add-ons, and GitHub checks for newer casters, packs missing new lines, and pack releases.
  `--settings --headless` speaks the same protocol on stdin/stdout, for testing.

## How it's built

```
Rocket League Stats API (TCP, localhost:49123)
        |  statsapi.js
        v
   GameModel  (app/engine/model.js)    the match: phase, clock, score, touches, possession,
        |                               pressure, kickoffs -> "moments" (pass, clear, 50/50,
        |                               shot, save, goal, clock mark, ...)
        v
   Director   (app/engine/director.js) what to say and when: calls with a priority and a
        |                               deadline (late = dropped; big calls cut in), flow at
        |                               broadcast pace, stories for the lulls, replay analysis
        v
   Library    (app/engine/library.js)  which recorded line: fits the time there is, fresh
        |                               this match/series, never a third time
        v
   Speaker -> Player (app/speaker.js, app/player.js)   plays it on one steady Windows audio stream, cuts with a fade
```

`app/commentary.js` wires these together and keeps what lasts longer than a match (the series,
lines said in it, RL Career Hub context). The line bank is `app/lines.js` (1.x, 111 call types)
plus `app/lines2.js` (2.0, 56 call types); `app/engine/catalog.js` merges them. More in
[docs/ENGINE.md](docs/ENGINE.md).

## Running it

**Windows, from a release:** run the Setup, or unzip the zip, put your voice pack zip next to
`RL Career Casters.exe`, start the exe, play. [docs/USER-GUIDE.txt](docs/USER-GUIDE.txt) is the full guide (settings, voice packs,
the demo, the match recorder, troubleshooting). `windows/` has the launchers.

**From source** (Node.js 22.2 or newer):

```
npm install
npm test             # engine tests (fake clock, runs in seconds)
node run.js --demo   # the opening minutes of a real match, no game needed
node run.js          # the real thing: start this, then Rocket League
node run.js --demo --language fr   # the same in French (or "language": "fr" in config.json)
```

**French** (2.4): `app/lang/fr-*.txt` is a line-for-line twin of the English bank (same
categories, same order, same `{fill-ins}`). Lines are still chosen by their English text, so every
rule in the director works unchanged; the caster says the French line at the same place, with
numbers, scores and speeds in French (`app/engine/lang.js`). The French bank is checked against the
English one when it loads, so a new English line needs its French twin.

Voice packs go in this folder when running from source. Audio playback uses Windows (PowerShell);
on other systems use `--silent` to see the lines without sound.

**Building the exe:** `python tools/build.py --base "RL Career Casters.exe" --version 2.0.1` takes a
release exe as the base (its Node runtime and native speech-engine DLLs), swaps in `app/`, and
injects the new bundle (needs `pip install pefile` and Node for `npx postject`). It also builds the settings
window, `windows/settings/Settings.cs`, into `app/settings.exe` with mono's `mcs` (a WinForms program on
.NET Framework 4, which every Windows 10 and 11 has; it opens at once and runs the exe hidden, with
`--settings --headless`, for everything it does). `app/settings-ui.ps1` is the fallback window.

**Building the installer:** `python tools/installer.py --exe "RL Career Casters.exe" --version 2.4.0`
makes `RL Career Casters Setup 2.4.0.exe` with NSIS 3 (`apt install nsis`, or NSIS on Windows; no
plugins). The voice packs it offers are in `windows/installer/packs.json`: add a public pack there
(its release download URL, size and license URL) and build again. Packs download with the `curl.exe`
that comes with Windows 10 and 11.

## Voice packs: the cloud studio

**From Settings (2.6):** the "Make a voice pack" tab does the whole studio with the player's own
RunPod API key: `app/studio.js` prices the GPUs from RunPod's catalog, rents the cheapest free one,
starts `studio/agent.py` on it (cloned from this repo at the release's tag), uploads the three clips
and settings, and polls until the pack is ready; then downloads it in pieces and deletes the pod.
The agent deletes its own pod too if the PC stops checking in. The job runs in its own hidden
process (`"RL Career Casters.exe" --studio <job.json>`), so Settings can close.


`studio/` records a voice pack on a rented GPU (RunPod) with Fish Audio Drama 3, cloning the voice
in three reference clips (hype, lively, calm). **Only clone your own voice, or the voice of someone
who has agreed to it** (the studio won't run until you confirm that in `settings.json`). The clips
aren't in this repo; add your own. See [studio/README.md](studio/README.md).

## Testing against real matches

`sim/` runs the engine over real matches in virtual time and grades it against what really
happened: Rocket League replays are converted into exactly what the Stats API would have sent,
plus an answer key (every touch, pass, 50/50, kickoff, save, goal, near miss and woodwork from the
ball's real path). On 76 sample replays, 2.0 grades **99.6/100** with its full line bank and
**92.2/100** with only the 1.x lines; the 1.x engine scored **67.6**. The match recorder
(`--capture`) saves real Stats API sessions in the same format. See [sim/README.md](sim/README.md).

## License

The source code is MIT ([LICENSE](LICENSE)). Releases are signed through SignPath Foundation: see
the [code signing policy](docs/CODE-SIGNING.md).

## Credits

Cloud studio voice packs are recorded with Fish Audio Drama 3 (Fish Audio Community License: free
for personal, non-commercial use) and checked with Whisper (MIT); live voices use Kyutai Pocket TTS
through sherpa-onnx (Apache 2.0). The crowd is cut from "Crowd Cheering in Stadium" by vishiv on
Pixabay (Pixabay Content License). French live voices (`"language": "fr"`, 2.4) are Piper "upmc"
(Pierre and Jessica, trained on the [UPMC Pierre](https://github.com/marytts/upmc-pierre-data) data,
CC BY-SA 4.0) with espeak-ng pronunciation data (GPL-3.0), downloaded on first use from the
sherpa-onnx releases; the French line bank is in `app/lang/`. The demo match (`app/demo_match.json.gz`) and the test replays
are sample replays from the [boxcars](https://github.com/nickbabcock/boxcars) project (MIT),
parsed with [subtr-actor](https://github.com/rlrml/subtr-actor). Voice pack clips are written down
on the PC with [whisper.cpp](https://github.com/ggml-org/whisper.cpp) (MIT) and OpenAI's Whisper models
(MIT), downloaded on first use, and M4A, AAC, FLAC and OGG clips are read with [FFmpeg](https://ffmpeg.org)
(the gyan.dev essentials build, GPL, downloaded on first use when such a clip is picked); `app/whisper-test.wav`, for Settings > More > Check it, is from
LibriSpeech (CC BY 4.0, a LibriVox public-domain reading). Not affiliated with Psyonix or
Epic Games; Rocket League is their trademark.
