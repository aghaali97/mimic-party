# Mimic Showdown 🎙️

## 🎮 [PLAY MIMIC SHOWDOWN NOW](https://mimic-showdown.sssh-abd-6291.chatgpt.site/)

**Direct game link:** https://mimic-showdown.sssh-abd-6291.chatgpt.site/

Open in Chrome on your phone or PC. Anyone can play without a GitHub account.

[Play on GitHub Pages](https://ssh-abedi.github.io/Mimic-Showdown/)

Mimic Showdown is a voice-imitation party game for phone and PC web browsers.

- Solo practice and online rooms for 1–5 players.
- Listen to the same challenge, record simultaneously, then watch each player jog to the mic for their playback.
- Waveform, pitch and timing accuracy scores, with tomatoes or confetti/roses and bonus score roll-ups.
- Five-round matches with a seven-slot bonus/sabotage wheel; seven-round matches omit the wheel.
- Lobby voice chat, mute/unmute phases, reconnecting, public/private rooms and pack ratings.
- All 40 original supplied challenges plus 13 new Telugu, Japanese anime and meme voice challenges; 53 clips across five packs.

## Current version

The GitHub Pages entry point at the repository root loads the current game directly from [`mimic-showdown/game/`](mimic-showdown/game/). The assets and audio are served by GitHub Pages, and the multiplayer room API uses the existing HTTPS service at `https://mimic-showdown.sssh-abd-6291.chatgpt.site/room-api/`. Players on either published frontend can join the same room with its code, without maintaining a duplicate database.

The previous implementation's `client/`, `server/`, legacy migrations, and assets are retained for history but are no longer the Pages entry point. The current code lives in `mimic-showdown/`.

## Build and test the current source

Requires Node 24, Bash, Python 3 and FFmpeg.

```sh
cd mimic-showdown
npm run build
npm run validate
node --test
```

The Worker entry point and database migrations are in the current source subdirectory. See [current source README](mimic-showdown/README.md) for build and deployment requirements. The hosting manifest uses a placeholder project ID; fill it with your own project ID when deploying a separate Sites project. No private credentials are included.

The cloud browser tested solo and synchronized multi-client gameplay, but real-device 3D and live microphone chat still require validation. Use headphones. Restricted networks can require a WebRTC relay.
