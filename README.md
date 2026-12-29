# Mimic Party 🎤

## Play now

Play now: https://aghaali97.github.io/mimic-party/?v=3

Multiplayer: Create a private room and share the join code. Friends open the link above, join with the code, tap Ready, and the host starts the game. 4-8 players, no account needed.


A multiplayer voice-imitation party game. Everyone hears the same challenge
clip, then each player walks to the centre microphone on a living-room stage,
performs an 8-second imitation, and gets an automatic **voice-match accuracy
score out of 100** revealed immediately after their turn. Closest voice wins —
no voting, no hidden roles.

## How it plays

- **4–8 players**, private join-code rooms, no accounts. Solo practice with
  bots is included.
- **5 or 7 rounds.** Pick a theme (All, Anime, Cute Electric Mouse, Telugu,
  Reels, Movie, Comedy, or your own uploaded pack) and a level
  (Casual / Party / Expert).
- Lobby ready-check: the host starts once every human player taps Ready.
- Each round: listen to the challenge (with transcript, romanization and
  translations where relevant), then players take turns — walk to the gold
  mic, record 8 seconds, watch the analysing state, and see the animated
  score reveal with a category breakdown and replay buttons.
- Round multipliers and bonuses (top mimic, 85+ star, good-vibes reactions)
  build the cumulative leaderboard; the finale shows every player's
  individual round scores and crowns the winner.
- Fullscreen living-room stage with animated full-body cartoon performers,
  tilted score cards, and a big pink score — designed mobile-first,
  landscape-friendly.

## Scoring (exactly 100)

| Category | Points |
| --- | ---: |
| Speech content | 25 |
| Pronunciation | 25 |
| Timing & rhythm | 15 |
| Pitch & intonation | 15 |
| Vocal delivery | 10 |
| Overall similarity | 10 |

Scores are calculated **on the server** from the uploaded audio, compared
against the stored reference clip (phonetic sound-sequence alignment, pitch
contour, timing/pauses, energy delivery) — never from browser transcripts and
never random. Weights are adjustable in the lobby and always total 100.
Quiet, short or silent takes report low confidence instead of invented
numbers. Recordings are temporary and deleted when the game ends.

## Voices

The built-in **Pop Culture Voice Challenges** pack is 35 original dialogue
performances generated with ElevenLabs human voices — anime adventure lines,
cute electric-mouse squeaks, Telugu mass/comedy dialogues, reels, movie and
comedy lines (English, Japanese, Hindi, Spanish, Telugu). No copyrighted
dialogue, no real-actor imitation, no robotic text-to-speech. MP3 masters
live in `client/src/assets/voices/`; metadata (transcript, translation,
romanization, difficulty) is in `client/src/voicePack.ts`.

Owners can also upload their own clips through the in-game Audio Library
Manager (with licensing metadata — unverified clips stay disabled).

## Tech

- **Client:** React + TypeScript + Tailwind CSS (`client/`)
- **Server:** typed server actions + Drizzle ORM over SQLite
  (`server/src/actions.ts`, `server/src/schema.ts`, migrations in `drizzle/`)
- **Sync:** server-authoritative state (phases, turns, timers, scores) with
  1-second client polling — no WebSockets.
- **Audio analysis:** `server/src/analysis.ts` (MFCC-style features, DTW
  alignment, pitch/timing/delivery scoring).

### Running it

Mimic Party was built as a **Muse web artifact**: it runs on the Muse
runtime, which provides the `@hatch/space-sdk` package (actions, database,
blob storage) referenced in `package.json`. That SDK is not published on npm,
so this source does not install standalone with `bun install` / `npm install`
outside Muse. To self-host, you would port `server/src/actions.ts` to your
own backend (the game logic, schema, migrations, client and voices are all
here) and replace the SDK calls with your own RPC/storage layer.

## Repository layout

```
client/    React app — stage, characters, audio, scoring UI, voice pack
server/    Server actions, audio analysis, database schema
drizzle/   SQLite migrations
space.json Muse artifact metadata
icon.webp  App icon
```

No user data, recordings, room codes or secrets are included in this export.
