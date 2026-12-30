# Mimic Showdown 🎙️

[Play the live game](https://mimic-showdown.sssh-abd-6291.chatgpt.site/).

A responsive 1–5-player voice-imitation party game for phone and desktop web. Solo works in the browser; online rooms share an authoritative clock, simultaneous one-shot capture, sequential audio replay, and synchronized score reveals. Scores compare waveform, timing and pitch without speech recognition. Five-round matches include a bonus and sabotage wheel; seven-round matches skip it. All 40 original supplied ElevenLabs clips remain in their two packs; 13 new prompts bring the library to 53. The new Telugu Mass and JJK Domains speech packs were generated with [ElevenLabs](https://elevenlabs.io/) and are provided for noncommercial play. The three Meme Voice Effects clips are from [FAAAH](https://www.myinstants.com/en/instant/faaah-63455/) [Iss Sajjan Ko Kya Takleef Hai Bhai](https://www.myinstants.com/en/instant/iss-sajjan-ko-kya-takleef-hai-bhai-9548/), and [Chalo](https://www.myinstants.com/en/instant/chalo-9295/), attributed in each manifest; third-party rights are not guaranteed by download availability. No Spider-Man song was downloaded or added.

Live room voice chat is separate from recorded challenges. The browser mutes it during recording and replay and reopens it during reaction windows. Real devices and restricted networks still require testing. Use headphones. No audio is sent in solo practice.

## Build and tests

Use Node 24, Python 3, Bash, and FFmpeg. Run:

```sh
npm run build
npm run validate
node --test
```

The Worker entry is `dist/server/index.js`; it needs a D1 database binding named `DB` and the SQL migrations under `drizzle/`. The game browser source is in `game/`, with the original clips and manifests under `voices/`. The bundle verifies every MP3 hash. Rebuild the reference RMS and pitch contour catalog with `python3 scripts/catalog.py`.

The site serves its own frontend and room API; the existing GitHub Pages origin can use the same room API via an origin-specific CORS policy. The GitHub frontend hosts the game and audio assets there, so the owner can retain the existing Pages link without a second multiplayer database. Room seat keys authenticate room actions. Rooms expire after around 15 minutes without contact; current takes are dropped after the round. A microphone is required for recording and play.

The Retro TV Studio stage has cobalt and tangerine set panels, a lit marquee, vintage TV, terrazzo floor, speakers and the shared animated 3D character rig. Both landscape and portrait compatibility backgrounds have matching retro décor for browsers without WebGL. Score effects and interface sound effects are separate from the voice challenges.

Recording timing: the audio thread is armed during the cue or demo; countdown and GO follow the shared round clock without waiting for a network poll. A short volatile microphone buffer recovers delayed arm messages, and bounded device-latency compensation preserves the scored clip's exact length. No extra audio is saved or uploaded.
