import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import {
  blip, blobToBase64, cancelSpeech, clipById, playClip, playRecordedAudio,
  blobToWav16k, unlockAudio, POP_CULTURE_CHALLENGES, POP_SUBCATEGORIES,
  synthImitationWav, type Clip,
} from "./audio";
import type { ScoreWeights } from "./scoring";
import { LibraryManager } from "./LibraryManager";
import { Character, PLAYER_COLORS, type Expression } from "./characters";
import { StageScene, HomeStageScene } from "./stage";

const FIELDS = actionFields<typeof Actions>();
type GameState = ApiResponse<typeof api, "getState">;
type Player = GameState["players"][number];
type Entry = GameState["entries"][number];

const SESSION_KEY = "echo-party-session";
const NAME_KEY = "echo-party-name";

type PackId = "pop-culture" | "mixed" | "custom";
const PACK_OPTIONS: { id: PackId; title: string; blurb: string }[] = [
  { id: "pop-culture", title: "Pop Culture Voice Challenges",
    blurb: "35 ElevenLabs voice clips — anime, cute electric mouse, Telugu, reels, movie & comedy. New style every round!" },
  { id: "mixed", title: "Mixed Party",
    blurb: "Pop Culture dialogues plus your enabled library clips." },
  { id: "custom", title: "My Audio Library",
    blurb: "Only your uploaded, enabled + license-verified clips from the Library Manager below." },
];

type ThemeId = "all" | "anime" | "mouse" | "telugu" | "reels" | "movie" | "comedy" | "custom";
type LevelId = "casual" | "party" | "expert";
type ReactionKind = "laugh" | "fire" | "clap" | "wow" | "vibes" | "tomato" | "micdrop" | "banana";
const THEME_OPTIONS: { id: ThemeId; title: string; emoji: string; color: string; sub?: string }[] = [
  { id: "all", title: "All Themes Mix", emoji: "🎲", color: "#ffd23f" },
  { id: "anime", title: "Anime Dialogue", emoji: "⚔️", color: "#ff5d73", sub: "Anime Dialogue" },
  { id: "mouse", title: "Cute Electric Mouse", emoji: "⚡", color: "#ffe14d", sub: "Cute Electric Mouse" },
  { id: "telugu", title: "Telugu Dialogues", emoji: "🔥", color: "#ff9f43", sub: "Telugu Dialogues" },
  { id: "reels", title: "Viral & Reels", emoji: "📱", color: "#4cc9f0", sub: "Viral & Reels Reactions" },
  { id: "movie", title: "Dramatic Movie Lines", emoji: "🎬", color: "#b388ff", sub: "Dramatic Movie Lines" },
  { id: "comedy", title: "Comedy Voices", emoji: "🤣", color: "#3fe0b0", sub: "Comedy Character Voices" },
  { id: "custom", title: "My Created Pack", emoji: "🎧", color: "#ff7ac6" },
];
const LEVEL_OPTIONS: { id: LevelId; title: string; emoji: string; blurb: string }[] = [
  { id: "casual", title: "Casual", emoji: "🌱", blurb: "Easy + Medium clips" },
  { id: "party", title: "Party", emoji: "🎉", blurb: "Every difficulty" },
  { id: "expert", title: "Expert", emoji: "👑", blurb: "Medium + Hard clips" },
];
const themeTitle = (id: string) => THEME_OPTIONS.find((o) => o.id === id)?.title ?? "All Themes Mix";
const levelTitle = (id: string) => LEVEL_OPTIONS.find((o) => o.id === id)?.title ?? "Party";

type Session = { code: string; token: string };

function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Session;
    return parsed.code && parsed.token ? parsed : null;
  } catch { return null; }
}

function EqBars({ playing, color = "#ffd23f" }: { playing: boolean; color?: string }) {
  return (
    <div className="flex h-10 items-end gap-1" aria-hidden="true">
      {[0.9, 0.55, 1, 0.7, 0.85, 0.5, 0.95].map((d, i) => (
        <span key={i} className="w-2 rounded-full"
          style={{
            height: "100%", background: color, transformOrigin: "bottom",
            transform: playing ? undefined : "scaleY(0.22)",
            animation: playing ? `eq-bar ${d}s ease-in-out ${i * 0.09}s infinite` : "none",
          }} />
      ))}
    </div>
  );
}

/** Deterministic reveal/listen waveform: bars fill as playback progresses. */
function Waveform({ seed, progress = 0, playing = false, color = "#ffd23f", label }: {
  seed: string; progress?: number; playing?: boolean; color?: string; label: string;
}) {
  const bars = useMemo(() => {
    let h = 2166136261;
    return Array.from({ length: 42 }, (_, i) => {
      h = ((h ^ (seed.charCodeAt(i % Math.max(1, seed.length)) + i * 31)) * 16777619) >>> 0;
      const wave = 0.35 + 0.65 * Math.abs(Math.sin(i * 0.55) * Math.cos(i * 0.23));
      return Math.min(1, wave * (0.55 + (h % 100) / 140));
    });
  }, [seed]);
  return (
    <div className="flex h-16 items-center justify-center gap-[3px]" role="img" aria-label={label}>
      {bars.map((v, i) => {
        const filled = progress > 0 && i / bars.length <= progress;
        return (
          <span key={i} className="w-[5px] shrink-0 rounded-full transition-all duration-150"
            style={{
              height: `${Math.round(12 + v * (playing ? 52 : 42))}px`,
              background: filled ? color : "var(--border)",
              opacity: filled ? 1 : 0.75,
              transform: playing && filled ? `scaleY(${0.85 + v * 0.3})` : undefined,
            }} />
        );
      })}
    </div>
  );
}

function Confetti() {
  const pieces = useMemo(() => Array.from({ length: 42 }, (_, i) => ({
    left: (i * 37) % 100,
    delay: (i % 14) * 0.16,
    color: PLAYER_COLORS[i % PLAYER_COLORS.length],
    size: 7 + (i % 4) * 3,
    round: i % 3 === 0,
  })), []);
  return (
    <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
      {pieces.map((p, i) => (
        <span key={i} style={{
          position: "absolute", top: -16, left: `${p.left}%`, width: p.size, height: p.size * 0.55,
          background: p.color, borderRadius: p.round ? "50%" : 2,
          animation: `confetti-fall 2.9s ease-in ${p.delay}s both`,
        }} />
      ))}
    </div>
  );
}

/* ---------------- App shell ---------------- */

export function App() {
  const [session, setSession] = useState<Session | null>(loadSession);
  // Full-screen mode: native fullscreen + landscape lock where the
  // shell allows it; otherwise the game fills the whole viewport
  // (fixed stage shell) so it still plays like a fullscreen game.
  const [fsMode, setFsMode] = useState<"off" | "pseudo" | "native">("off");
  useEffect(() => {
    const sync = () => {
      if (!document.fullscreenElement) {
        setFsMode((m) => (m === "native" ? "off" : m));
      }
    };
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  const exitFullscreen = useCallback(async () => {
    const orientation = screen.orientation as ScreenOrientation & {
      unlock?: () => void;
    };
    if (document.fullscreenElement) {
      try { await document.exitFullscreen(); } catch { /* already out */ }
    }
    try { orientation.unlock?.(); } catch { /* not locked */ }
    setFsMode("off");
  }, []);
  const toggleFullscreen = useCallback(async () => {
    const orientation = screen.orientation as ScreenOrientation & {
      lock?: (o: string) => Promise<void>;
    };
    if (fsMode !== "off") {
      await exitFullscreen();
      return;
    }
    try {
      await document.documentElement.requestFullscreen();
      setFsMode("native");
    } catch {
      setFsMode("pseudo");
    }
    try { await orientation.lock?.("landscape"); } catch { /* rotate hint covers it */ }
  }, [fsMode, exitFullscreen]);
  // Escape routes that never trap the player: swipe down from the top
  // edge, or Escape. Listeners are passive and never preventDefault, so
  // normal scrolling and touch keep working in fullscreen.
  useEffect(() => {
    if (fsMode === "off") return;
    let start: { x: number; y: number; t: number } | null = null;
    const onTouchStart = (e: TouchEvent) => {
      const touch = e.touches[0];
      start = touch && touch.clientY <= 40
        ? { x: touch.clientX, y: touch.clientY, t: Date.now() }
        : null;
    };
    const onTouchMove = (e: TouchEvent) => {
      if (!start) return;
      const touch = e.touches[0];
      if (!touch) return;
      const dy = touch.clientY - start.y;
      const dx = Math.abs(touch.clientX - start.x);
      if (dy >= 72 && dy > dx * 1.5 && Date.now() - start.t < 900) {
        start = null;
        void exitFullscreen();
      }
    };
    const onTouchEnd = () => { start = null; };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") void exitFullscreen();
    };
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("touchcancel", onTouchEnd, { passive: true });
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchEnd);
      window.removeEventListener("keydown", onKey);
    };
  }, [fsMode, exitFullscreen]);
  const join = (s: Session) => {
    localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    setSession(s);
  };
  const leave = () => {
    localStorage.removeItem(SESSION_KEY);
    setSession(null);
  };
  // First tap anywhere unlocks recorded-audio playback for the whole
  // session, so listen-phase and blind-playback voices can auto-play.
  useEffect(() => {
    const unlock = () => unlockAudio();
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);
  return (
    <div className={fsMode === "pseudo"
      ? "fixed inset-0 z-40 overflow-y-auto bg-[#2a1218] text-[var(--text)] [touch-action:pan-y]"
      : "min-h-screen text-[var(--text)]"}>
      <SafeAreaTopScrim backgroundColor="#2a1218" />
      {session
        ? <Room session={session} onLeave={leave}
            isFullscreen={fsMode !== "off"} onToggleFullscreen={() => void toggleFullscreen()} />
        : <Home onJoin={join}
            isFullscreen={fsMode !== "off"} onToggleFullscreen={() => void toggleFullscreen()} />}
      {fsMode !== "off" && (
        <button type="button" onClick={() => void exitFullscreen()}
          aria-label="Exit fullscreen (or swipe down from the top edge)"
          title="Exit fullscreen — or swipe down from the top edge"
          className="btn-party bottom-safe-offset-3 fixed right-3 z-[70] bg-[#ff5d73] px-4 py-2.5 text-sm font-extrabold text-white shadow-[0_6px_18px_rgba(0,0,0,0.55)] ring-2 ring-white/70">
          ⤢ Exit fullscreen
        </button>
      )}
    </div>
  );
}

/* ---------------- Home ---------------- */

function Home({ onJoin, isFullscreen, onToggleFullscreen }: {
  onJoin: (s: Session) => void;
  isFullscreen: boolean; onToggleFullscreen: () => void;
}) {
  const [name, setName] = useState(() => localStorage.getItem(NAME_KEY) ?? "");
  const [code, setCode] = useState("");
  const [reconnectCode, setReconnectCode] = useState("");
  const [notice, setNotice] = useState("");
  const [mode, setMode] = useState<"create" | "join">("create");
  const [pack, setPack] = useState<PackId>("pop-culture");
  const [totalRounds, setTotalRounds] = useState<5 | 7>(5);
  const [theme, setTheme] = useState<ThemeId>("all");
  const [level, setLevel] = useState<LevelId>("party");

  const remember = () => localStorage.setItem(NAME_KEY, name.trim());
  const create = useMutation({
    mutationFn: (soloTest: boolean) => api.createRoom({ name: name.trim(), soloTest, pack, totalRounds, theme, level }),
    onSuccess: (r) => { remember(); onJoin({ code: r.code, token: r.token }); },
    onError: (e) => setNotice(e instanceof Error ? e.message : "Could not create the room."),
  });
  const joinRoom = useMutation({
    mutationFn: () => api.joinRoom({ code: code.trim().toUpperCase(), name: name.trim(), ...(reconnectCode.trim() ? { token: reconnectCode.trim() } : {}) }),
    onSuccess: (r) => { remember(); onJoin({ code: r.code, token: r.token }); },
    onError: (e) => setNotice(e instanceof Error ? e.message : "Could not join that room."),
  });
  const busy = create.isPending || joinRoom.isPending;
  const guardName = (): boolean => {
    if (name.trim()) return true;
    setNotice("Enter your name first — that's who the crowd will cheer for.");
    return false;
  };

  const focusField = (id: string) => {
    const el = document.getElementById(id);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
    window.setTimeout(() => el?.focus({ preventScroll: true }), 250);
  };
  const stageCreate = (soloTest: boolean) => {
    if (!guardName()) { focusField("player-name"); return; }
    setMode("create");
    create.mutate(soloTest);
  };
  const stageJoin = () => {
    setMode("join");
    focusField(name.trim() ? "join-code" : "player-name");
  };
  return (
    <main className="room-shell">
      <div className="room-stage-area">
        <HomeStageScene isFullscreen={isFullscreen} onToggleFullscreen={onToggleFullscreen}
          onCreate={() => stageCreate(false)} onSolo={() => stageCreate(true)}
          onJoin={stageJoin} busy={busy} creating={create.isPending} />
      </div>
      <div className="room-panel pb-safe">
      <h1 className="font-display mt-2 text-center text-3xl font-extrabold leading-tight">
        Hear it. Echo it. <span className="text-[var(--accent)]">Closest voice wins.</span>
      </h1>
      <section className="mt-4 rounded-[var(--radius)] bg-[var(--surface)] p-5 shadow-[0_10px_0_rgba(0,0,0,0.25)]">
        <label htmlFor="player-name" className="font-display text-lg font-bold">Your stage name</label>
        <input id="player-name" {...FIELDS.createRoom.name} value={name}
          onChange={(e) => setName(e.target.value)} placeholder="e.g. Alex"
          className="mt-2 w-full rounded-2xl border-2 border-[var(--border)] bg-[var(--bg)] px-4 py-3 text-lg font-bold text-[var(--text)] outline-none focus:border-[var(--accent)]" />

        {mode === "create" ? (
          <div className="mt-5 space-y-3">
            <PackPicker pack={pack} onPick={setPack} />
            <MatchSetup totalRounds={totalRounds} theme={theme} level={level}
              onChange={(s) => { setTotalRounds(s.totalRounds); setTheme(s.theme); setLevel(s.level); }} />
            <p className="text-center text-sm font-bold text-[var(--dim)]">
              Pick your pack, rounds, theme and level — then hit the big
              Create button on the stage. Solo test fills the room with
              labelled bots so you can try the whole game alone.
            </p>
          </div>
        ) : (
          <div className="mt-5 space-y-3">
            <label htmlFor="join-code" className="font-display text-lg font-bold">Room code</label>
            <input id="join-code" {...FIELDS.joinRoom.code} value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="ABC12"
              autoCapitalize="characters" autoComplete="off"
              className="w-full rounded-2xl border-2 border-[var(--border)] bg-[var(--bg)] px-4 py-3 text-center text-2xl font-black tracking-[0.35em] text-[var(--text)] outline-none focus:border-[var(--accent)]" />
            <p className="text-sm text-[var(--dim)]">
              Disconnected? This device resumes automatically. On a new device, paste the reconnect code you copied in the lobby.
              Joining mid-game? You'll spectate this round and play from the next.
            </p>
            <label htmlFor="reconnect-code" className="font-display text-base font-bold">Reconnect code <span className="text-[var(--dim)]">(only if reclaiming your seat)</span></label>
            <input id="reconnect-code" value={reconnectCode}
              onChange={(e) => setReconnectCode(e.target.value)} placeholder="Paste private reconnect code"
              autoComplete="off" aria-label="Reconnect code"
              className="w-full rounded-2xl border-2 border-[var(--border)] bg-[var(--bg)] px-4 py-3 font-bold text-[var(--text)] outline-none focus:border-[var(--accent)]" />
            <button type="button" disabled={busy || code.trim().length < 4}
              onClick={() => guardName() && joinRoom.mutate()}
              className="btn-party w-full bg-[var(--mint)] py-4 text-xl text-[#053527]">
              {joinRoom.isPending ? "Joining…" : "Join the party"}
            </button>
            <button type="button" onClick={() => setMode("create")}
              className="btn-party w-full bg-transparent py-2 text-sm text-[var(--dim)] shadow-none">
              ← Back to create a room
            </button>
          </div>
        )}
        {notice && <p role="alert" className="mt-4 rounded-2xl bg-[#4a1530] px-4 py-3 font-bold text-[#ffb3c0]">{notice}</p>}
      </section>

      <section className="mt-6 grid gap-3 sm:grid-cols-3">
        {[
          ["1 · Ready + listen", "Everyone taps Ready, then hears the same challenge with its waveform reveal."],
          ["2 · One-shot perform", "Countdown… walk to the centre mic, ONE 8-second attempt. No retakes!"],
          ["3 · Score + bonuses", "Instant /100 reveal, then round cards: score × multiplier + top-mimic/star/good-vibes bonuses build your cumulative total."],
        ].map(([title, body]) => (
          <div key={title} className="rounded-[var(--radius)] bg-[var(--surface)] p-4">
            <h2 className="font-display text-lg font-bold text-[var(--accent)]">{title}</h2>
            <p className="mt-1 text-sm text-[var(--dim)]">{body}</p>
          </div>
        ))}
      </section>
      <PopCultureLibrary />
      <section id="create-pack" className="mt-6 rounded-[var(--radius)] bg-[var(--surface)] p-5 text-center shadow-[0_10px_0_rgba(0,0,0,0.25)]">
        <p className="text-4xl" aria-hidden="true">🎧</p>
        <h2 className="font-display mt-1 text-3xl font-extrabold">Create your own pack</h2>
        <p className="mx-auto mt-1 max-w-md text-[var(--dim)]">
          Upload your own original or licensed voice clips below, tag the theme,
          language and difficulty, verify the license, enable — then pick
          “My Created Pack” as the theme in your lobby.
        </p>
      </section>
      <LibraryManager />
      <HelpSection />
      <p className="mt-5 text-center text-sm text-[var(--dim)]">
        Recordings are temporary and deleted when the game ends. No mic? A silly synth echo stands in for you.
      </p>
      </div>
    </main>
  );
}


/* ---------------- Audio packs & Pop Culture library ---------------- */

function PackPicker({ pack, onPick, disabled = false }: {
  pack: PackId; onPick: (p: PackId) => void; disabled?: boolean;
}) {
  return (
    <fieldset>
      <legend className="font-display text-lg font-bold">Choose the audio pack</legend>
      <div className="mt-2 space-y-2">
        {PACK_OPTIONS.map((opt) => (
          <button key={opt.id} type="button" disabled={disabled}
            aria-pressed={pack === opt.id} onClick={() => onPick(opt.id)}
            className={`w-full rounded-2xl border-2 px-4 py-3 text-left transition-colors ${
              pack === opt.id
                ? "border-[var(--accent)] bg-[var(--surface-2)]"
                : "border-[var(--border)] bg-[var(--bg)]"}`}>
            <span className="font-display flex items-center justify-between gap-2 text-lg font-extrabold">
              {opt.title}
              {pack === opt.id && <span aria-hidden="true" className="text-[var(--accent)]">✓</span>}
            </span>
            <span className="mt-0.5 block text-sm text-[var(--dim)]">{opt.blurb}</span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}

const DIFFICULTY_COLORS: Record<string, string> = {
  Easy: "#3fe0b0", Medium: "#ffd23f", Hard: "#ff9f43", Expert: "#ff5d73",
};

function ChallengeBadges({ clip }: { clip: Clip }) {
  if (clip.kind !== "voice" && clip.kind !== "custom") return null;
  return (
    <div className="flex flex-wrap items-center justify-center gap-1.5">
      <span className="rounded-full bg-[var(--coral)] px-2.5 py-1 text-xs font-black uppercase tracking-wide text-white">
        {clip.subcategory ?? clip.category}
      </span>
      <span className="rounded-full bg-[var(--bg)] px-2.5 py-1 text-xs font-black uppercase tracking-wide text-[var(--sky)]">
        {clip.languageLabel}
      </span>
      <span className="rounded-full bg-[var(--bg)] px-2.5 py-1 text-xs font-black uppercase tracking-wide"
        style={{ color: DIFFICULTY_COLORS[clip.difficulty ?? "Easy"] }}>
        {clip.difficulty}
      </span>
      <span className="rounded-full bg-[var(--bg)] px-2.5 py-1 text-xs font-black uppercase tracking-wide text-[var(--dim)]">
        {clip.style}
      </span>
    </div>
  );
}

/** Browse + replay every Pop Culture challenge before the game starts. */
function PopCultureLibrary() {
  const [sub, setSub] = useState<string>(POP_SUBCATEGORIES[0]);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [playError, setPlayError] = useState("");
  const [progress, setProgress] = useState(0);
  const [, setVoicesTick] = useState(0);
  useEffect(() => {
    const bump = () => setVoicesTick((t) => t + 1);
    window.speechSynthesis?.addEventListener?.("voiceschanged", bump);
    return () => {
      window.speechSynthesis?.removeEventListener?.("voiceschanged", bump);
      cancelSpeech();
    };
  }, []);
  const list = POP_CULTURE_CHALLENGES.filter((c) => c.subcategory === sub);
  const play = (clip: Clip) => {
    unlockAudio();
    setPlayError("");
    setProgress(0);
    setPlayingId(clip.id);
    playClip(
      clip,
      () => setPlayingId((id) => (id === clip.id ? null : id)),
      (err) => setPlayError(err.message),
      (t) => setProgress(t),
    );
  };
  return (
    <section className="mt-6 rounded-[var(--radius)] bg-[var(--surface)] p-5 shadow-[0_10px_0_rgba(0,0,0,0.25)]"
      aria-label="Pop Culture Voice Challenges library">
      <p className="font-display text-sm font-extrabold uppercase tracking-widest text-[var(--coral)]">
        Browse themes
      </p>
      <h2 className="font-display mt-1 text-3xl font-extrabold leading-tight">
        Pick a theme, hear the voices
      </h2>
      <p className="mt-2 text-[var(--dim)]">
        35 ElevenLabs voice challenges across 6 themes. Tap a theme card,
        play a voice, then copy it at the centre mic!
      </p>
      <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3" role="group" aria-label="Browse themes">
        {THEME_OPTIONS.filter((o) => o.sub).map((o) => {
          const count = POP_CULTURE_CHALLENGES.filter((c) => c.subcategory === o.sub).length;
          const active = sub === o.sub;
          return (
            <button key={o.id} type="button" aria-pressed={active}
              onClick={() => o.sub && setSub(o.sub)}
              className="rounded-2xl border-2 p-3.5 text-left transition-transform active:scale-95"
              style={{
                borderColor: active ? o.color : "var(--border)",
                background: active ? "var(--surface-2)" : "var(--bg)",
              }}>
              <span className="text-3xl" aria-hidden="true">{o.emoji}</span>
              <span className="font-display mt-1 block font-extrabold leading-tight">{o.title}</span>
              <span className="text-xs font-black uppercase tracking-wide" style={{ color: o.color }}>
                {count} voices
              </span>
            </button>
          );
        })}
        <a href="#create-pack"
          className="rounded-2xl border-2 border-dashed border-[var(--border)] bg-[var(--bg)] p-3.5 text-left">
          <span className="text-3xl" aria-hidden="true">➕</span>
          <span className="font-display mt-1 block font-extrabold leading-tight">Create a pack</span>
          <span className="text-xs font-black uppercase tracking-wide text-[#ff7ac6]">Your own clips</span>
        </a>
      </div>
      <div className="mt-4 flex flex-wrap gap-2" role="tablist" aria-label="Challenge subcategory">
        {POP_SUBCATEGORIES.map((name) => (
          <button key={name} type="button" role="tab" aria-selected={sub === name}
            onClick={() => setSub(name)}
            className={`btn-party px-3.5 py-2 text-sm ${sub === name
              ? "bg-[var(--accent)] text-[var(--on-accent)]"
              : "bg-[var(--bg)] text-[var(--dim)] shadow-none"}`}>
            {name}
          </button>
        ))}
      </div>
      {playError && (
        <p role="alert" className="mt-3 rounded-2xl bg-[var(--coral)] px-4 py-3 font-bold text-white">
          {playError}
        </p>
      )}
      <ul className="mt-4 space-y-2.5">
        {list.map((clip) => (
          <li key={clip.id} className="rounded-2xl bg-[var(--bg)] p-3.5">
            <div className="flex items-start gap-3">
              <button type="button" onClick={() => play(clip)}
                aria-label={`Play voice: ${clip.title}`}
                className="btn-party flex shrink-0 items-center gap-1.5 bg-[var(--accent)] px-4 py-3 text-base text-[var(--on-accent)]">
                {playingId === clip.id
                  ? <>♪ {progress.toFixed(1)}s</>
                  : <>▶ Play voice</>}
              </button>
              <div className="min-w-0 flex-1">
                <h3 className="font-display text-lg font-extrabold leading-tight">{clip.title}</h3>
                <p lang={clip.language} className="mt-0.5 font-bold leading-snug">“{clip.transcript}”</p>
                {clip.romanization && (
                  <p className="mt-0.5 text-sm font-bold text-[var(--sky)]">{clip.romanization}</p>
                )}
                {clip.translation && (
                  <p className="mt-0.5 text-sm text-[var(--dim)]">{clip.translation}</p>
                )}
                {clip.translationHi && (
                  <p className="mt-0.5 text-sm text-[var(--dim)]">हिंदी: {clip.translationHi}</p>
                )}
                <p className="mt-1.5 text-xs font-black uppercase tracking-wide text-[var(--dim)]">
                  {clip.languageLabel} ·{" "}
                  <span style={{ color: DIFFICULTY_COLORS[clip.difficulty ?? "Easy"] }}>{clip.difficulty}</span>
                  {" "}· {clip.style}
                  {clip.durationSec ? ` · ${clip.durationSec.toFixed(1)}s` : ""}
                </p>
              </div>
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm text-[var(--dim)]">
        Original ElevenLabs-generated voice performances, built into the game —
        the same recording plays for every player, on every device.
      </p>
    </section>
  );
}

function HelpSection() {
  return (
    <section className="mt-6 rounded-[var(--radius)] bg-[var(--surface)] p-5" aria-label="How Mimic Party works">
      <h2 className="font-display text-2xl font-extrabold">How it works</h2>
      <ul className="mt-2 list-disc space-y-1.5 pl-5 text-[var(--dim)]">
        <li><strong className="text-[var(--text)]">Play:</strong> create a room, share the 5-letter code, 4–8 players. Host picks 5 or 7 rounds, a theme (browse themes on the home screen, or create your own pack) and a level (Casual/Party/Expert clip difficulty). Everyone taps Ready in the lobby, then each round: waveform reveal + listen → countdown → players perform one by one at the centre microphone (one 8-second shot, no retakes) → instant voice-match reveal → walk back → next performer. Round results show score cards with playback; cumulative points = score × round multiplier (R1 ×1 up to R5 ×2, R7 ×2.5) + bonuses (top mimic +10, 85+ star +5, good vibes sent before results +2 each, cap +10). Funny reactions fly all game; ✨ good vibes go to a specific player. Highest cumulative score wins; ties share the rank. No manual voting.</li>
        <li><strong className="text-[var(--text)]">Scoring, honestly:</strong> each imitation is compared with the original audio — speech content 25, pronunciation 25, timing &amp; rhythm 15, pitch &amp; intonation 15, vocal delivery 10, overall similarity 10 — exactly 100 points (the host can rebalance the sliders in the lobby, always totalling 100). Every category is measured on the server from your recorded audio against the original voice — no browser transcript is trusted. Your natural voice and accent are normalized out, so the sound sequence of the line, its rhythm and expression count, not sounding like the actor. Word scoring is phonetic-shape based (there is no server speech-recognition transcript), so confidence is labelled medium, or low for quiet/short takes. If a category can't be measured reliably it is left unscored and the confidence label says so instead of inventing a number.</li>
        <li><strong className="text-[var(--text)]">Full screen:</strong> tap ⛶ Full screen (top-right of the stage) and rotate your phone sideways — the living-room stage fills the screen with score cards on top and controls docked beside it. In portrait the stage sits on top and controls scroll below.</li>
        <li><strong className="text-[var(--text)]">Reconnect:</strong> same device resumes automatically. New device: copy your private reconnect code in the lobby first, then paste it when joining — a display name alone never reclaims a seat. Joining mid-game spectates the current round; you play from the next.</li>
        <li><strong className="text-[var(--text)]">Add clips:</strong> use the Audio Library Manager above — upload, preview, set category/language/difficulty/transcript/romanization/translations, record licensing, then enable. Only enabled + license-verified clips enter games (My Audio Library / Mixed packs). Unverified clips stay disabled.</li>
        <li><strong className="text-[var(--text)]">Voices, honestly:</strong> Pop Culture challenges are 35 original dialogue performances generated with ElevenLabs human voices and embedded in the game as real MP3 audio files — no robotic device text-to-speech. Uploaded library clips are your own real audio files.</li>
        <li><strong className="text-[var(--text)]">Sync, honestly:</strong> this hosted app syncs through server actions with a 1-second refresh, not WebSockets — the server owns every phase, turn and timer, and stage movement is interpolated from server timestamps so all screens show the same performer. The server re-analyzes your uploaded performance audio against the original clip and derives the official score itself; nobody can score another player's take.</li>
        <li><strong className="text-[var(--text)]">Privacy:</strong> player recordings are temporary and deleted when the game ends or everyone leaves. Rooms expire after 12 hours.</li>
        <li><strong className="text-[var(--text)]">On Windows (PowerShell):</strong> Mimic Party is hosted — nothing to install or run locally:
          <pre className="mt-1.5 whitespace-pre-wrap break-words rounded-xl bg-[var(--bg)] p-3 text-xs text-[var(--dim)]">{`# No local server needed. In PowerShell you can just open your browser:
Start-Process "https://muse.ai"
# Then open the Mimic Party space, create a room, share the code.`}</pre>
        </li>
      </ul>
    </section>
  );
}

/* ---------------- Room ---------------- */

function Room({ session, onLeave, isFullscreen, onToggleFullscreen }: {
  session: Session; onLeave: () => void;
  isFullscreen: boolean; onToggleFullscreen: () => void;
}) {
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState("");
  const [nowTick, setNowTick] = useState(Date.now());
  const [micLevel, setMicLevel] = useState(0);
  const [playback, setPlayback] = useState<{ level: number; active: boolean }>({ level: 0, active: false });
  const offsetRef = useRef(0);

  const state = useQuery({
    queryKey: ["echo-state", session.code],
    queryFn: async () => {
      const data = await api.getState({ code: session.code, token: session.token });
      offsetRef.current = data.serverNow - Date.now();
      return data;
    },
    refetchInterval: 1000,
    retry: 2,
  });
  const data = state.data;

  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 120);
    return () => clearInterval(id);
  }, []);

  const invalidate = useCallback(
    () => queryClient.invalidateQueries({ queryKey: ["echo-state", session.code] }),
    [queryClient, session.code],
  );
  const fail = useCallback((e: unknown) => setNotice(e instanceof Error ? e.message : "Something went wrong. Try again."), []);

  const addBot = useMutation({ mutationFn: () => api.addBot(session), onSuccess: invalidate, onError: fail });
  const removeBot = useMutation({
    mutationFn: (playerId: number) => api.removeBot({ ...session, playerId }),
    onSuccess: invalidate, onError: fail,
  });
  const start = useMutation({ mutationFn: () => api.startGame(session), onSuccess: invalidate, onError: fail });
  const setPack = useMutation({
    mutationFn: (pack: PackId) => api.setPack({ ...session, pack }),
    onSuccess: invalidate, onError: fail,
  });
  const setWeights = useMutation({
    mutationFn: (weights: ScoreWeights) => api.setWeights({ ...session, weights }),
    onSuccess: invalidate, onError: fail,
  });
  const advance = useMutation({ mutationFn: () => api.hostAdvance(session), onSuccess: invalidate, onError: fail });
  const playAgain = useMutation({ mutationFn: () => api.playAgain(session), onSuccess: invalidate, onError: fail });
  const react = useMutation({
    mutationFn: (args: { kind: ReactionKind; targetPlayerId?: number }) =>
      api.sendReaction({ ...session, ...args }),
    onSuccess: invalidate, onError: fail,
  });
  const setReady = useMutation({
    mutationFn: (ready: boolean) => api.setReady({ ...session, ready }),
    onSuccess: invalidate, onError: fail,
  });
  const setSettings = useMutation({
    mutationFn: (s: MatchSettings) => api.setGameSettings({ ...session, ...s }),
    onSuccess: invalidate, onError: fail,
  });
  const leave = useMutation({
    mutationFn: () => api.leaveRoom(session),
    onSuccess: onLeave,
    onError: onLeave,
  });

  if (state.isPending) {
    return (
      <main className="flex h-[100dvh] flex-col items-center justify-center gap-4 px-4">
        <div className="anim-bob"><Character color={1} size={96} expression="sing" /></div>
        <p className="font-display text-xl font-bold">Opening room {session.code}…</p>
      </main>
    );
  }
  if (state.error || !data) {
    return (
      <main className="mx-auto max-w-md px-4 pt-16 text-center">
        <Character color={0} size={96} expression="sleep" />
        <h1 className="font-display mt-3 text-2xl font-extrabold">This room is gone</h1>
        <p className="mt-2 text-[var(--dim)]">
          {state.error instanceof Error ? state.error.message : "The room may have ended or expired."}
        </p>
        <button type="button" onClick={onLeave} className="btn-party mt-6 bg-[var(--accent)] px-8 py-3.5 text-lg text-[var(--on-accent)]">
          Back to start
        </button>
      </main>
    );
  }

  const me = data.players.find((p) => p.id === data.meId);
  const isHost = data.hostPlayerId === data.meId;
  const serverNow = nowTick + offsetRef.current;
  const secondsLeft = data.phaseEndsAt ? Math.max(0, Math.ceil((data.phaseEndsAt - serverNow) / 1000)) : null;
  const clip: Clip | undefined = clipById(data.clipId) ?? (data.clip ? {
    id: data.clip.id, title: data.clip.title, category: data.clip.category,
    hint: data.clip.description || "Imitate this uploaded challenge clip.",
    kind: "custom", audioUrl: data.clip.audioUrl,
    language: data.clip.language, languageLabel: data.clip.language,
    transcript: data.clip.transcript || undefined,
    translation: data.clip.translation || undefined,
    translationHi: data.clip.translationHi || undefined,
    romanization: data.clip.romanization || undefined,
    difficulty: (["Easy", "Medium", "Hard", "Expert"].includes(data.clip.difficulty)
      ? data.clip.difficulty : "Medium") as Clip["difficulty"],
    style: `${data.clip.sourceType} · ${data.clip.licenseStatus}`,
  } : undefined);

  return (
    <main className="room-shell">
      <div className="room-stage-area">
        <StageScene data={data} serverNow={serverNow} micLevel={micLevel}
          playbackLevel={playback.level} playbackActive={playback.active}
          onLeave={() => leave.mutate()} leaving={leave.isPending}
          isFullscreen={isFullscreen} onToggleFullscreen={onToggleFullscreen} />
      </div>
      <div className="room-panel pb-safe">
      {notice && (
        <p role="alert" className="anim-pop mt-4 rounded-2xl bg-[#4a1530] px-4 py-3 font-bold text-[#ffb3c0]">
          {notice}
          <button type="button" aria-label="Dismiss message" onClick={() => setNotice("")}
            className="float-right px-2 font-black">×</button>
        </p>
      )}

      {me?.spectator && (
        <p className="anim-pop mt-4 rounded-2xl bg-[#123a4a] px-4 py-3 text-center font-extrabold text-[#aee6ff]">
          You're spectating round {data.round} — you perform from round {me.activeFromRound}. React and enjoy the show!
        </p>
      )}
      {data.phase !== "lobby" && data.phase !== "finished" && (
        <ReactionsBar reactions={data.reactions} players={data.players}
          onReact={(kind) => react.mutate({ kind })} busy={react.isPending} />
      )}

      {data.phase === "lobby" && (
        <Lobby data={data} session={session} isHost={isHost}
          onSetReady={(r) => setReady.mutate(r)} readyBusy={setReady.isPending}
          onSetSettings={(s) => setSettings.mutate(s)}
          onSetPack={(pack) => setPack.mutate(pack)}
          onSetWeights={(w) => setWeights.mutate(w)}
          onAddBot={() => addBot.mutate()} addingBot={addBot.isPending}
          onRemoveBot={(id) => removeBot.mutate(id)}
          onStart={() => start.mutate()} starting={start.isPending} />
      )}

      {data.phase !== "lobby" && data.phase !== "finished" && clip && (
        <ChallengeCard data={data} clip={clip} secondsLeft={secondsLeft} />
      )}

      {(data.phase === "listen" || data.phase === "perform") && clip && (
        <PerformPanel data={data} clip={clip} session={session} isHost={isHost}
          micLevel={micLevel}
          onPlayback={(level, active) => setPlayback((prev) =>
            prev.active === active && Math.abs(prev.level - level) < 0.02 ? prev : { level, active })}
          onVibes={(targetPlayerId) => react.mutate({ kind: "vibes", targetPlayerId })}
          secondsLeft={secondsLeft} serverNow={serverNow}
          onAdvance={() => advance.mutate()} advancing={advance.isPending}
          onError={fail} invalidate={invalidate} onLevel={setMicLevel} />
      )}

      {data.phase === "scoring" && clip && (
        <ScoringPanel data={data} clip={clip} session={session} isHost={isHost}
          serverNow={serverNow} onAdvance={() => advance.mutate()} advancing={advance.isPending}
          onError={fail} invalidate={invalidate} />
      )}

      {data.phase === "results" && clip && (
        <ResultsPanel data={data} clip={clip} isHost={isHost} secondsLeft={secondsLeft}
          onVibes={(targetPlayerId) => react.mutate({ kind: "vibes", targetPlayerId })}
          serverNow={serverNow}
          onAdvance={() => advance.mutate()} advancing={advance.isPending} />
      )}

      {data.phase === "finished" && (
        <Finale data={data} isHost={isHost} meId={data.meId}
          onPlayAgain={() => playAgain.mutate()} restarting={playAgain.isPending} onLeave={onLeave} />
      )}

      </div>
    </main>
  );
}


const WEIGHT_LABELS: { key: keyof ScoreWeights; label: string; hint: string }[] = [
  { key: "content", label: "Speech content", hint: "same words, same order" },
  { key: "pronunciation", label: "Pronunciation", hint: "each sound clean" },
  { key: "timing", label: "Timing & rhythm", hint: "pauses + length" },
  { key: "pitch", label: "Pitch & intonation", hint: "rises + falls" },
  { key: "delivery", label: "Vocal delivery", hint: "energy + emotion" },
  { key: "similarity", label: "Overall similarity", hint: "sound shape" },
];

/**
 * Move one weight and rebalance the others proportionally so the six
 * categories always total exactly 100 points.
 */
function rebalanceWeights(w: ScoreWeights, key: keyof ScoreWeights, value: number): ScoreWeights {
  const keys = WEIGHT_LABELS.map((l) => l.key);
  const next = { ...w, [key]: Math.max(0, Math.min(100, Math.round(value))) };
  const others = keys.filter((k) => k !== key);
  const remaining = 100 - next[key];
  const otherTotal = others.reduce((a, k) => a + w[k], 0);
  let assigned = 0;
  others.forEach((k, i) => {
    if (i === others.length - 1) {
      next[k] = remaining - assigned;
    } else {
      next[k] = otherTotal > 0
        ? Math.round((w[k] / otherTotal) * remaining)
        : Math.round(remaining / others.length);
      assigned += next[k];
    }
  });
  return next;
}

/** Host-configurable automatic scoring weights — always exactly 100. */
function WeightsPicker({ weights, isHost, onSetWeights }: {
  weights: ScoreWeights; isHost: boolean; onSetWeights: (w: ScoreWeights) => void;
}) {
  const [draft, setDraft] = useState<ScoreWeights | null>(null);
  const shown = draft ?? weights;
  const total = Object.values(shown).reduce((a, b) => a + b, 0);
  const commit = () => { if (draft) { onSetWeights(draft); setDraft(null); } };
  return (
    <div className="mt-5 rounded-[var(--radius)] bg-[var(--surface)] p-4">
      <h2 className="font-display text-lg font-bold">Automatic voice-match scoring</h2>
      <p className="text-sm text-[var(--dim)]">
        No voting — the server scores every performance out of 100 against the
        original voice: words, pronunciation, timing, pitch, delivery and
        similarity. {isHost
          ? "Drag a slider and the others rebalance — the total always stays 100."
          : "The host sets the weights."}
      </p>
      <div className="mt-3 space-y-2.5">
        {WEIGHT_LABELS.map(({ key, label, hint }) => (
          <div key={key} className="flex items-center gap-3">
            <label htmlFor={`weight-${key}`} className="w-36 shrink-0 text-sm font-extrabold leading-tight">
              {label}
              <span className="block text-xs font-bold text-[var(--dim)]">{hint}</span>
            </label>
            <input id={`weight-${key}`} type="range" min={0} max={70} step={1}
              value={shown[key]} disabled={!isHost}
              aria-label={`${label} weight`}
              onChange={(e) => setDraft(rebalanceWeights(shown, key, Number(e.target.value)))}
              onPointerUp={commit}
              onKeyUp={commit}
              onBlur={commit}
              className="min-w-0 flex-1 accent-[#ffd23f]" />
            <span className="w-14 shrink-0 text-right font-display font-extrabold text-[var(--accent)]">
              {shown[key]} pts
            </span>
          </div>
        ))}
      </div>
      <p className="mt-3 text-right font-display font-extrabold" aria-live="polite">
        Total: <span className="text-[var(--accent)]">{total} / 100</span>
      </p>
    </div>
  );
}

/* ---------------- Match setup: rounds / theme / level ---------------- */

type MatchSettings = { totalRounds: 5 | 7; theme: ThemeId; level: LevelId };

function MatchSetup({ totalRounds, theme, level, onChange, disabled = false }: {
  totalRounds: 5 | 7; theme: ThemeId; level: LevelId;
  onChange: (s: MatchSettings) => void; disabled?: boolean;
}) {
  const set = (patch: Partial<MatchSettings>) =>
    onChange({ totalRounds, theme, level, ...patch });
  return (
    <div className="space-y-4">
      <fieldset>
        <legend className="font-display text-lg font-bold">Match length</legend>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {([5, 7] as const).map((n) => (
            <button key={n} type="button" disabled={disabled} aria-pressed={totalRounds === n}
              onClick={() => set({ totalRounds: n })}
              className={`btn-party py-3 text-lg ${totalRounds === n
                ? "bg-[var(--accent)] text-[var(--on-accent)]" : "bg-[var(--bg)] text-[var(--dim)] shadow-none"}`}>
              {n} rounds{n === 7 ? " 🏁" : ""}
            </button>
          ))}
        </div>
        <p className="mt-1.5 text-sm text-[var(--dim)]">
          Later rounds multiply: R1 ×1 · R2 ×1.25 · R3 ×1.5 · R4 ×1.75 · R5 ×2
          {totalRounds === 7 ? " · R6 ×2.25 · R7 ×2.5" : ""} — plus bonuses.
        </p>
      </fieldset>
      <fieldset>
        <legend className="font-display text-lg font-bold">Theme</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {THEME_OPTIONS.map((o) => (
            <button key={o.id} type="button" disabled={disabled} aria-pressed={theme === o.id}
              onClick={() => set({ theme: o.id })}
              className="btn-party px-3.5 py-2 text-sm"
              style={theme === o.id
                ? { background: o.color, color: "#241447" }
                : { background: "var(--bg)", color: "var(--dim)", boxShadow: "none" }}>
              {o.emoji} {o.title}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="font-display text-lg font-bold">Level</legend>
        <div className="mt-2 grid grid-cols-3 gap-2">
          {LEVEL_OPTIONS.map((o) => (
            <button key={o.id} type="button" disabled={disabled} aria-pressed={level === o.id}
              onClick={() => set({ level: o.id })}
              className={`rounded-2xl border-2 px-2 py-2.5 text-center ${level === o.id
                ? "border-[var(--accent)] bg-[var(--surface-2)]" : "border-[var(--border)] bg-[var(--bg)]"}`}>
              <span className="text-xl" aria-hidden="true">{o.emoji}</span>
              <span className="font-display block font-extrabold leading-tight">{o.title}</span>
              <span className="block text-xs font-bold text-[var(--dim)]">{o.blurb}</span>
            </button>
          ))}
        </div>
      </fieldset>
    </div>
  );
}

/* ---------------- Lobby ---------------- */

function Lobby({ data, session, isHost, onSetReady, readyBusy, onSetSettings, onSetPack, onSetWeights, onAddBot, addingBot, onRemoveBot, onStart, starting }: {
  data: GameState; session: Session; isHost: boolean;
  onSetReady: (ready: boolean) => void; readyBusy: boolean;
  onSetSettings: (s: MatchSettings) => void;
  onSetPack: (pack: PackId) => void;
  onSetWeights: (w: ScoreWeights) => void;
  onAddBot: () => void; addingBot: boolean;
  onRemoveBot: (id: number) => void;
  onStart: () => void; starting: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const [micState, setMicState] = useState<"idle" | "testing" | "ok" | "denied">("idle");
  const [level, setLevel] = useState(0);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef(0);

  const stopMicTest = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setLevel(0);
  }, []);
  useEffect(() => stopMicTest, [stopMicTest]);

  const testMic = async () => {
    if (micState === "testing") { stopMicTest(); setMicState("ok"); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      setMicState("testing");
      const ctx = new AudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const buf = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteTimeDomainData(buf);
        let peak = 0;
        for (const v of buf) peak = Math.max(peak, Math.abs(v - 128) / 128);
        setLevel(Math.min(1, peak * 2.2));
        rafRef.current = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      setMicState("denied");
    }
  };

  const [copiedReconnect, setCopiedReconnect] = useState(false);
  const copyReconnect = async () => {
    try {
      await navigator.clipboard.writeText(session.token);
      setCopiedReconnect(true);
      setTimeout(() => setCopiedReconnect(false), 1800);
    } catch { setCopiedReconnect(false); }
  };
  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(data.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch { setCopied(false); }
  };

  const seats = Array.from({ length: 8 }, (_, i) => data.players[i]);
  const me = data.players.find((p) => p.id === data.meId);
  const humans = data.players.filter((p) => !p.isBot);
  const readyCount = data.players.filter((p) => p.ready).length;
  const allReady = humans.filter((p) => p.present).every((p) => p.ready);
  const ready = data.players.length >= 4 && allReady;

  return (
    <section className="anim-pop mt-3">
      <div className="rounded-[var(--radius)] bg-[var(--surface)] p-4 text-center shadow-[0_10px_0_rgba(0,0,0,0.25)]">
        <p className="font-display text-base font-bold text-[var(--dim)]">Lobby — friends join with this code</p>
        <p className="font-display my-0.5 text-5xl font-extrabold tracking-[0.18em] text-[var(--accent)]">{data.code}</p>
        <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
          <button type="button" onClick={copyCode} className="btn-party bg-[var(--surface-2)] px-5 py-2 text-sm">
            {copied ? "Copied!" : "Copy code"}
          </button>
          <button type="button" onClick={copyReconnect} className="btn-party bg-transparent px-3 py-2 text-sm text-[var(--sky)] shadow-none">
            {copiedReconnect ? "Reconnect code copied — keep it private!" : "Copy my private reconnect code"}
          </button>
        </div>
        <p className="text-xs text-[var(--dim)]">Reconnect code only reclaims your seat on another device. Never share it.</p>
        <p className="mt-2 text-sm text-[var(--dim)]">
          {data.players.length}/8 players in · {readyCount}/{data.players.length} ready · {data.totalRounds} rounds · {themeTitle(data.theme)} · {levelTitle(data.level)} level
          {data.players.some((p) => p.isBot) && " · bots are labelled, perform at the mic with synth voices, and are auto-scored too"}
        </p>
      </div>

      <ul className="mt-3 space-y-1.5" aria-label="Players in room">
        {seats.map((p, i) => p ? (
          <li key={p.id} className="anim-pop flex items-center gap-2.5 rounded-2xl bg-[var(--surface)] px-3 py-1.5"
            style={{ animationDelay: `${i * 0.04}s` }}>
            <Character color={p.color} size={34} expression={p.ready ? "laugh" : p.isBot ? "think" : "idle"}
              crown={data.hostPlayerId === p.id} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-extrabold leading-tight">
                {p.name}{p.id === data.meId ? " (you)" : ""}
                {data.hostPlayerId === p.id ? " · Host" : ""}
              </span>
              <span className="block text-[11px] font-bold text-[var(--dim)]">
                Lv {p.playerLevel} · ✨{p.vibes}
              </span>
            </span>
            <span className={`shrink-0 text-xs font-black uppercase ${p.ready ? "text-[var(--mint)]" : "text-[var(--coral)]"}`}>
              {p.isBot ? "Bot · Ready ✓" : !p.present ? "Away" : p.ready ? "Ready ✓" : "Not ready"}
            </span>
            {isHost && p.isBot && (
              <button type="button" aria-label={`Remove bot ${p.name}`} onClick={() => onRemoveBot(p.id)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--bg)] font-black text-[var(--dim)]">
                ×
              </button>
            )}
          </li>
        ) : (
          <li key={i} className="flex items-center gap-2.5 rounded-2xl border-2 border-dashed border-[var(--border)] px-3 py-2.5 text-[var(--dim)]">
            <span className="font-display text-lg font-extrabold">?</span>
            <span className="text-sm font-bold">Empty seat — share code {data.code}</span>
          </li>
        ))}
      </ul>

      <div className="mt-3 rounded-[var(--radius)] bg-[var(--surface)] p-4 text-center">
        <h2 className="font-display text-xl font-extrabold">
          {allReady && data.players.length >= 4 ? "Everyone's ready! 🎉" : `Ready check — ${readyCount}/${data.players.length}`}
        </h2>
        <p className="mt-1 text-sm text-[var(--dim)]">
          {me?.ready
            ? "You're locked in. The host starts when every present player is ready."
            : "Tap Ready when your mic, voice and courage are warmed up."}
        </p>
        <button type="button" disabled={readyBusy} aria-pressed={!!me?.ready}
          onClick={() => onSetReady(!me?.ready)}
          className={`btn-party mt-3 w-full py-4 text-2xl ${me?.ready
            ? "bg-[var(--mint)] text-[#053527]" : "bg-[var(--accent)] text-[var(--on-accent)]"}`}>
          {me?.ready ? "✓ I'm ready!" : "I'm ready!"}
        </button>
        {me?.ready && (
          <button type="button" disabled={readyBusy} onClick={() => onSetReady(false)}
            className="btn-party mt-2 bg-transparent px-4 py-2 text-sm text-[var(--dim)] shadow-none">
            Wait, not ready yet
          </button>
        )}
      </div>

      <div className="mt-5 rounded-[var(--radius)] bg-[var(--surface)] p-4">
        <h2 className="font-display text-lg font-bold">Match setup {isHost ? "" : "(host picks)"}</h2>
        <div className="mt-3">
          <MatchSetup totalRounds={data.totalRounds === 7 ? 7 : 5}
            theme={data.theme} level={data.level}
            disabled={!isHost} onChange={onSetSettings} />
        </div>
      </div>

      <div className="mt-5 rounded-[var(--radius)] bg-[var(--surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold">Microphone check</h2>
            <p className="text-sm text-[var(--dim)]">
              {micState === "denied"
                ? "Mic blocked — no problem, a silly synth echo will stand in for you."
                : micState === "ok"
                ? "Mic sounds great. You're ready to echo."
                : "Say something silly and watch the meter dance."}
            </p>
          </div>
          <button type="button" onClick={testMic}
            className="btn-party bg-[var(--sky)] px-6 py-3 text-base text-[#06283a]">
            {micState === "testing" ? "Stop test" : "Test microphone"}
          </button>
        </div>
        <div className="mt-3 h-4 overflow-hidden rounded-full bg-[var(--bg)]" aria-hidden="true">
          <div className="h-full rounded-full transition-[width] duration-75"
            style={{ width: `${Math.round(level * 100)}%`, background: "linear-gradient(90deg,#3fe0b0,#ffd23f,#ff5d73)" }} />
        </div>
      </div>

      <div className="mt-5 rounded-[var(--radius)] bg-[var(--surface)] p-4">
        {isHost ? (
          <PackPicker pack={data.pack} onPick={onSetPack} />
        ) : (
          <>
            <h2 className="font-display text-lg font-bold">Audio pack</h2>
            <p className="mt-1 font-extrabold text-[var(--accent)]">
              {PACK_OPTIONS.find((o) => o.id === data.pack)?.title}
            </p>
            <p className="text-sm text-[var(--dim)]">
              {PACK_OPTIONS.find((o) => o.id === data.pack)?.blurb}
            </p>
          </>
        )}
      </div>

      <WeightsPicker weights={data.weights} isHost={isHost} onSetWeights={onSetWeights} />

      {isHost ? (
        <div className="mt-5 space-y-3">
          <button type="button" onClick={onStart} disabled={!ready || starting}
            className="btn-party w-full bg-[var(--coral)] py-4 text-2xl text-white">
            {starting ? "Raising the curtain…" : ready ? `Start ${data.totalRounds}-round party!`
              : data.players.length < 4
                ? `Waiting for ${4 - data.players.length} more player${4 - data.players.length === 1 ? "" : "s"}…`
                : `Waiting for everyone to tap Ready (${readyCount}/${data.players.length})`}
          </button>
          {data.players.length < 8 && (
            <button type="button" onClick={onAddBot} disabled={addingBot}
              className="btn-party w-full bg-[var(--surface-2)] py-3 text-lg">
              {addingBot ? "Waking a bot…" : "Add a bot to fill a seat"}
            </button>
          )}
        </div>
      ) : (
        <p className="font-display mt-6 text-center text-xl font-bold text-[var(--dim)]">
          {allReady ? "All ready — waiting for the host to start…" : "Tap I'm ready above, then the host can start."}
        </p>
      )}
    </section>
  );
}

/* ---------------- Challenge card + animated stage ---------------- */

function ChallengeCard({ data, clip, secondsLeft }: {
  data: GameState; clip: Clip; secondsLeft: number | null;
}) {
  const isVoice = clip.kind === "voice" || clip.kind === "custom";
  return (
    <section className="anim-pop relative mt-3 overflow-hidden rounded-[var(--radius)] bg-[var(--surface)] px-5 pb-4 pt-5 text-center shadow-[0_10px_0_rgba(0,0,0,0.25)]">
      <div className="relative mt-2 flex items-center justify-center gap-3">
        <span className="rounded-full bg-[var(--bg)] px-3 py-1 text-xs font-black uppercase tracking-wider text-[var(--dim)]">
          {clip.category}
        </span>
        <span className="rounded-full bg-[var(--accent)] px-3 py-1 text-xs font-black uppercase tracking-wider text-[var(--on-accent)]"
          aria-label={`Round multiplier times ${data.multiplier}`}>
          Round ×{data.multiplier} pts
        </span>
        <span className="rounded-full bg-[var(--bg)] px-3 py-1 text-xs font-black uppercase tracking-wider text-[var(--sky)]">
          {themeTitle(data.theme)} · {levelTitle(data.level)}
        </span>
        {secondsLeft !== null && data.phase === "listen" && (
          <span aria-label={`${secondsLeft} seconds left`}
            className={`font-display text-2xl font-extrabold ${secondsLeft <= 3 ? "text-[var(--coral)]" : "text-[var(--accent)]"}`}>
            {secondsLeft}s
          </span>
        )}
      </div>
      <h2 className="font-display relative mt-1 text-3xl font-extrabold leading-tight sm:text-4xl">{clip.title}</h2>
      {isVoice ? (
        <div className="relative mt-3">
          <ChallengeBadges clip={clip} />
          <blockquote lang={clip.language}
            className="mx-auto mt-3 max-w-xl rounded-2xl bg-[var(--bg)] px-4 py-3 text-xl font-extrabold leading-snug">
            “{clip.transcript}”
          </blockquote>
          {clip.romanization && (
            <p className="mx-auto mt-2 max-w-xl font-bold text-[var(--sky)]">{clip.romanization}</p>
          )}
          {clip.translation && (
            <p className="mx-auto mt-1 max-w-xl text-sm font-bold text-[var(--dim)]">{clip.translation}</p>
          )}
          {clip.translationHi && (
            <p className="mx-auto mt-1 max-w-xl text-sm font-bold text-[var(--dim)]">हिंदी: {clip.translationHi}</p>
          )}
        </div>
      ) : clip.phrase && data.phase !== "results" ? (
        <p className="relative mt-1 text-lg font-bold text-[var(--dim)]">Imitate the phrase: “{clip.phrase}”</p>
      ) : null}
      <p className="relative mt-2 text-[var(--dim)]">{clip.hint}</p>
    </section>
  );
}

/* ---------------- Listen + turn-by-turn performance ---------------- */

function PerformPanel({ data, clip, session, isHost, micLevel, onPlayback, onVibes, secondsLeft, serverNow, onAdvance, advancing, onError, invalidate, onLevel }: {
  data: GameState; clip: Clip; session: Session; isHost: boolean; micLevel: number;
  onPlayback: (level: number, active: boolean) => void;
  onVibes: (targetPlayerId: number) => void; secondsLeft: number | null;
  serverNow: number; onAdvance: () => void; advancing: boolean;
  onError: (e: unknown) => void; invalidate: () => void;
  onLevel: (level: number) => void;
}) {
  const me = data.players.find((p) => p.id === data.meId);
  const performer = data.players.find((p) => p.id === data.performerId);
  const iAmPerformer = data.performerId === data.meId && data.phase === "perform";
  const iAmNext = data.phase === "perform"
    && data.turnOrder[data.turnIndex + 1] === data.meId;
  const submitted = me?.submitted ?? false;

  const [playing, setPlaying] = useState(false);
  const [heardKey, setHeardKey] = useState("");
  const [playError, setPlayError] = useState("");
  const [playProgress, setPlayProgress] = useState(0);
  const [micState, setMicState] = useState<"unknown" | "ready" | "denied" | "recording" | "analyzing" | "uploading">("unknown");
  const [pending, setPending] = useState<{ blob: Blob; mime: string } | null>(null);
  const [analysisFailed, setAnalysisFailed] = useState(false);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const playedKeyRef = useRef("");
  const recordingKeyRef = useRef("");
  const rafRef = useRef(0);

  const playOriginal = useCallback(() => {
    setPlaying(true);
    setPlayError("");
    setPlayProgress(0);
    const key = `${data.round}-${clip.id}`;
    playClip(
      clip,
      () => { setPlaying(false); onPlayback(0, false); },
      (err) => { setPlaying(false); onPlayback(0, false); setPlayError(err.message); },
      (t) => { setPlayProgress(t); if (t > 0.1) setHeardKey(key); },
      (level) => onPlayback(level, true),
    );
  }, [clip, data.round, onPlayback]);

  // Never let the original voice bleed into a recording.
  useEffect(() => {
    if (data.phase === "perform") { cancelSpeech(); setPlaying(false); onPlayback(0, false); }
  }, [data.phase, onPlayback]);

  // Auto-play the original once when the listen phase opens.
  useEffect(() => {
    const key = `${data.round}-${data.clipId}`;
    if (data.phase === "listen" && playedKeyRef.current !== key) {
      playedKeyRef.current = key;
      const t = setTimeout(playOriginal, 450);
      return () => clearTimeout(t);
    }
  }, [data.phase, data.round, data.clipId, playOriginal]);

  const upload = useCallback(async (blob: Blob, mime: string) => {
    setMicState("analyzing");
    try {
      // Upload as 16 kHz WAV: the server re-analyzes the audio itself
      // against the original clip and derives the official score.
      let uploadBlob = blob;
      let uploadMime = mime;
      try {
        uploadBlob = await blobToWav16k(blob);
        uploadMime = "audio/wav";
      } catch { /* keep original format; client score is checked instead */ }
      const audioBase64 = await blobToBase64(uploadBlob);
      // The server analyzes before answering; scored=false means the
      // take could not be measured — keep it for an analysis retry and
      // show the error state instead of any invented number.
      const result = await api.submitRecording({ ...session, audioBase64, mime: uploadMime });
      if (result.scored) {
        setPending(null);
        setAnalysisFailed(false);
        blip(1318, 0.18);
      } else {
        setPending({ blob, mime });
        setAnalysisFailed(true);
      }
      invalidate();
    } catch (e) {
      setPending({ blob, mime });
      onError(e);
    } finally {
      setMicState((s) => (s === "uploading" || s === "analyzing" ? "ready" : s));
    }
  }, [session, invalidate, onError]);

  const ensureMic = useCallback(async (): Promise<MediaStream | null> => {
    if (streamRef.current?.active) return streamRef.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      streamRef.current = stream;
      setMicState((s) => (s === "recording" || s === "uploading" || s === "analyzing" ? s : "ready"));
      return stream;
    } catch {
      setMicState("denied");
      return null;
    }
  }, []);

  // Warm up the mic while walking in / waiting as next performer.
  useEffect(() => {
    if ((iAmPerformer || iAmNext) && !submitted && !me?.spectator) void ensureMic();
  }, [iAmPerformer, iAmNext, submitted, me?.spectator, ensureMic]);

  const stopRecording = useCallback(() => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
  }, []);

  // Start my one recording attempt when my record stage opens.
  useEffect(() => {
    if (!iAmPerformer || data.turnStage !== "record" || submitted || me?.spectator) return;
    const key = `${data.round}-${data.turnIndex}`;
    if (recordingKeyRef.current === key) return;
    recordingKeyRef.current = key;
    let cancelled = false;
    void (async () => {
      const stream = await ensureMic();
      if (cancelled || !stream || typeof MediaRecorder === "undefined") return;
      const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"]
        .find((m) => MediaRecorder.isTypeSupported(m)) ?? "";
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      recorderRef.current = recorder;
      chunksRef.current = [];
      recorder.ondataavailable = (e) => { if (e.data.size) chunksRef.current.push(e.data); };
      recorder.onstop = () => {
        cancelAnimationFrame(rafRef.current);
        onLevel(0);
        const type = recorder.mimeType || mime || "audio/webm";
        const blob = new Blob(chunksRef.current, { type });
        if (blob.size > 400) void upload(blob, type.split(";")[0] ?? "audio/webm");
        else setMicState("ready");
      };
      // Live level -> stage mouth + mic glow.
      try {
        const ctx = new AudioContext();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        ctx.createMediaStreamSource(stream).connect(analyser);
        const buf = new Uint8Array(analyser.frequencyBinCount);
        let smoothed = 0;
        const tick = () => {
          analyser.getByteTimeDomainData(buf);
          let peak = 0;
          for (const v of buf) peak = Math.max(peak, Math.abs(v - 128) / 128);
          // Fast attack, gentle release: mouth opens on syllables
          // and closes smoothly between them instead of jittering.
          smoothed = Math.max(Math.min(1, peak * 2.4), smoothed * 0.7);
          onLevel(smoothed);
          rafRef.current = requestAnimationFrame(tick);
        };
        tick();
      } catch { /* meter is decorative */ }
      recorder.start(250);
      setMicState("recording");
      const endsAt = data.phaseEndsAt ?? serverNow + 8000;
      const stopIn = Math.max(600, endsAt - serverNow - 150);
      setTimeout(stopRecording, stopIn);
    })();
    return () => { cancelled = true; };
    // serverNow intentionally sampled once at record start.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [iAmPerformer, data.turnStage, data.round, data.turnIndex, submitted, ensureMic, upload, stopRecording]);

  // Release the mic after my turn.
  useEffect(() => {
    if (data.phase === "scoring" || data.phase === "results") {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      recordingKeyRef.current = "";
      onLevel(0);
    }
  }, [data.phase, onLevel]);

  const sendSynth = async () => {
    try {
      const blob = await synthImitationWav(clip);
      await upload(blob, "audio/wav");
    } catch (e) { onError(e); }
  };

  if (data.phase === "listen") {
    return (
      <section className="anim-pop mt-4 rounded-[var(--radius)] bg-[var(--surface)] p-5 text-center">
        <p className="font-display text-sm font-extrabold uppercase tracking-[0.22em] text-[var(--sky)]">
          🎧 Reveal — listen to the original
        </p>
        <div className="mx-auto mt-2 max-w-md rounded-2xl bg-[var(--bg)] px-3 py-2">
          <Waveform seed={clip.id} playing={playing}
            progress={clip.durationSec ? Math.min(1, playProgress / clip.durationSec) : playing ? 0.5 : 0}
            label={`Waveform of the original challenge${playing ? ", playing" : ""}`} />
          <p className="pb-1 text-xs font-black uppercase tracking-wide text-[var(--dim)]">
            {playing ? `Playing ${playProgress.toFixed(1)}s${clip.durationSec ? ` / ${clip.durationSec.toFixed(1)}s` : ""}`
              : clip.durationSec ? `${clip.durationSec.toFixed(1)}s challenge` : "Challenge audio"}
            {" "}· Round ×{data.multiplier} points
          </p>
        </div>
        <button type="button" onClick={() => { unlockAudio(); playOriginal(); }}
          className="btn-party mt-3 bg-[var(--accent)] px-8 py-3.5 text-xl text-[var(--on-accent)]">
          {playing
            ? `♪ Playing… ${playProgress.toFixed(1)}s`
            : heardKey === `${data.round}-${clip.id}`
              ? clip.kind === "voice" ? "▶ Replay the voice" : "▶ Play the sound again"
              : clip.kind === "voice" ? "▶ Play the voice" : "▶ Play the sound"}
        </button>
        {playError && (
          <p role="alert" className="mx-auto mt-3 max-w-sm rounded-2xl bg-[var(--coral)] px-4 py-3 font-bold text-white">
            {playError}
          </p>
        )}
        <p className="mt-3 text-sm text-[var(--dim)]">
          Performances start in {secondsLeft ?? "a few"}s — countdown, walk to the centre mic,
          ONE 8-second shot each (no retakes), score revealed right after every take.
          Send good vibes during a reveal for bonus points!
          {micState === "denied" && " Your mic is blocked — a silly synth echo will stand in for you."}
        </p>
        {isHost && (
          <button type="button" onClick={onAdvance} disabled={advancing}
            className="btn-party mt-3 bg-[var(--surface-2)] px-6 py-2.5 text-base">
            Everyone's heard it — start performances
          </button>
        )}
      </section>
    );
  }

  // perform phase
  const doneCount = data.players.filter((p) => p.submitted).length;
  return (
    <section className={`anim-pop mt-4 rounded-[var(--radius)] bg-[var(--surface)] p-5 text-center ${
      data.turnStage === "reveal" ? "relative z-40 -mt-12 mx-1 shadow-[0_14px_36px_rgba(0,0,0,0.5)] outline outline-2 outline-[var(--accent)]" : ""}`}>
      {me?.spectator && data.turnStage !== "analyzing" && data.turnStage !== "reveal" ? (
        <>
          <h3 className="font-display text-2xl font-extrabold text-[var(--sky)]">Spectating this round</h3>
          <p className="mt-1 text-[var(--dim)]">You perform next round. Watch {performer?.name} at the mic!</p>
        </>
      ) : data.turnStage === "walk-in" ? (
        <>
          <p className="font-display text-sm font-extrabold uppercase tracking-[0.22em] text-[var(--sky)]">
            {iAmPerformer ? "Your one shot starts in" : `${performer?.name ?? "Next performer"} — one shot in`}
          </p>
          <p key={secondsLeft} className="anim-pop font-display text-7xl font-extrabold leading-none text-[var(--accent)]"
            aria-live="polite" aria-label={`Recording starts in ${secondsLeft ?? 3} seconds`}>
            {Math.min(3, Math.max(1, secondsLeft ?? 3))}
          </p>
          <h3 className="font-display mt-1 text-2xl font-extrabold">
            {iAmPerformer ? "Your turn! 🎤" : `${performer?.name} walks to the centre mic…`}
          </h3>
          <p className="mt-1 text-[var(--dim)]">
            {iAmPerformer && micState === "denied"
              ? "Mic is blocked — you'll send a silly synth echo when you reach the mic."
              : "One attempt only — 8 seconds at the microphone. No retakes, make it count!"}
          </p>
        </>
      ) : iAmPerformer && data.turnStage === "record" ? (
        micState === "recording" ? (
          <>
            <p className="font-display flex items-center justify-center gap-2 text-2xl font-extrabold text-[var(--coral)]">
              <span className="anim-pulse-ring inline-block h-4 w-4 rounded-full bg-[var(--coral)]" />
              Recording at the centre mic… {secondsLeft ?? 0}s
            </p>
            <div className="mx-auto mt-2 flex h-14 max-w-md items-center justify-center gap-[3px] rounded-2xl bg-[var(--bg)] px-3"
              role="img" aria-label="Live microphone waveform">
              {Array.from({ length: 36 }, (_, i) => {
                const v = Math.min(1, micLevel * (0.45 + Math.abs(Math.sin(i * 1.7 + (secondsLeft ?? 0))) * 0.9));
                return <span key={i} className="w-[5px] shrink-0 rounded-full bg-[var(--coral)] transition-all duration-100"
                  style={{ height: `${Math.round(8 + v * 40)}px` }} />;
              })}
            </div>
            <div className="mx-auto mt-2 h-3 max-w-md overflow-hidden rounded-full bg-[var(--bg)]"
              role="progressbar" aria-valuenow={secondsLeft ?? 0} aria-valuemin={0} aria-valuemax={8}
              aria-label="Recording time left">
              <div className="h-full rounded-full bg-[var(--coral)] transition-all duration-300"
                style={{ width: `${Math.max(0, Math.min(100, ((secondsLeft ?? 0) / 8) * 100))}%` }} />
            </div>
            <button type="button" onClick={stopRecording}
              className="btn-party mt-4 bg-[var(--mint)] px-8 py-3.5 text-lg text-[#053527]">
              I'm done ✓
            </button>
            <p className="mt-2 text-sm text-[var(--dim)]">One shot only — give it everything!</p>
          </>
        ) : micState === "denied" || pending ? (
          <>
            <h3 className="font-display text-2xl font-extrabold">
              {pending ? "Upload hiccup" : "No microphone access"}
            </h3>
            <p className="mx-auto mt-1 max-w-md text-[var(--dim)]">
              {pending
                ? "Your recording is safe on this device — tap to send it again."
                : "Allow mic access in your browser for the real thing, or send a silly synth echo so you still get scored."}
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-3">
              {pending && (
                <button type="button" onClick={() => void upload(pending.blob, pending.mime)}
                  className="btn-party bg-[var(--mint)] px-7 py-3.5 text-lg text-[#053527]">
                  Send my recording
                </button>
              )}
              <button type="button" onClick={() => void sendSynth()}
                className="btn-party bg-[var(--accent)] px-7 py-3.5 text-lg text-[var(--on-accent)]">
                Send a silly synth echo
              </button>
            </div>
          </>
        ) : (
          <h3 className="font-display text-2xl font-extrabold">
            {micState === "analyzing" ? "Scoring your voice match…"
              : micState === "uploading" ? "Sending your performance…"
              : "Getting your mic ready…"}
          </h3>
        )
      ) : data.turnStage === "analyzing" ? (
        <>
          <div className="flex justify-center"><EqBars playing /></div>
          <h3 className="font-display mt-2 text-3xl font-extrabold" aria-live="polite">
            Analyzing {performer?.name ?? "the"}'s voice match… 🎧
          </h3>
          <p className="mx-auto mt-1 max-w-md text-[var(--dim)]">
            {iAmPerformer
              ? analysisFailed
                ? "The judges couldn't measure that take — no score was invented. Retry the analysis, or send a silly synth echo instead."
                : "Your take is with the judges — comparing words, pronunciation, timing, pitch and delivery with the original. Your accuracy pops up here the moment it's ready."
              : `Comparing ${performer?.name}'s take with the original — words, pronunciation, timing, pitch and delivery. The score reveals for everyone at once.`}
          </p>
          {iAmPerformer && (pending || micState === "denied") && (
            <div className="mt-4 flex flex-wrap justify-center gap-3">
              {pending && (
                <button type="button" onClick={() => void upload(pending.blob, pending.mime)}
                  className="btn-party bg-[var(--mint)] px-7 py-3.5 text-lg text-[#053527]">
                  {analysisFailed ? "Retry analysis" : "Send my recording"}
                </button>
              )}
              <button type="button" onClick={() => void sendSynth()}
                className="btn-party bg-[var(--accent)] px-7 py-3.5 text-lg text-[var(--on-accent)]">
                Send a silly synth echo
              </button>
            </div>
          )}
          <p className="mt-3 text-sm font-bold text-[var(--dim)]">
            Nobody walks back or performs next until this result is in.
          </p>
        </>
      ) : data.turnStage === "reveal" ? (
        <ScoreReveal key={`${data.round}-${data.turnIndex}`} data={data} clip={clip} session={session} isHost={isHost}
          onVibes={onVibes} onPlayback={onPlayback}
          secondsLeft={secondsLeft} serverNow={serverNow} invalidate={invalidate} onError={onError}
          pending={iAmPerformer ? pending : null}
          analysisFailed={analysisFailed}
          onRetry={() => { if (pending) void upload(pending.blob, pending.mime); }}
          onSynth={() => void sendSynth()} />
      ) : iAmPerformer && data.turnStage === "walk-back" ? (
        <>
          <h3 className="font-display text-2xl font-extrabold text-[var(--mint)]">
            {me?.roundScore !== null && me?.roundScore !== undefined
              ? `You scored ${me.roundScore}/100! 👏`
              : "Performance locked in! 👏"}
          </h3>
          <p className="mt-1 text-[var(--dim)]">Walking back to your spot — next performer coming up.</p>
          {pending && (
            <button type="button" onClick={() => void upload(pending.blob, pending.mime)}
              className="btn-party mt-3 bg-[var(--mint)] px-7 py-3 text-lg text-[#053527]">
              Send my recording
            </button>
          )}
        </>
      ) : (
        <>
          <h3 className="font-display text-2xl font-extrabold">
            {submitted ? "Your performance is in ✓" : iAmNext ? "You're up next — get ready!" : `Watching ${performer?.name ?? "the stage"}…`}
          </h3>
          <p className="mt-1 text-[var(--dim)]">
            {data.turnStage === "record"
              ? `${performer?.name} is at the microphone. Cheer with reactions!`
              : `Turn ${data.turnIndex + 1} of ${data.turnOrder.length} · ${doneCount} performance${doneCount === 1 ? "" : "s"} done`}
          </p>
          {pending && (
            <button type="button" onClick={() => void upload(pending.blob, pending.mime)}
              className="btn-party mt-3 bg-[var(--mint)] px-7 py-3 text-lg text-[#053527]">
              Send my recording
            </button>
          )}
        </>
      )}
      {isHost && performer && data.turnStage !== "reveal" && (
        <div>
          <button type="button" onClick={onAdvance} disabled={advancing}
            className="btn-party mt-4 bg-[var(--surface-2)] px-5 py-2 text-sm text-[var(--dim)]">
            {data.turnStage === "analyzing"
              ? `Show ${performer.name}'s result now (host)`
              : `Skip ${performer.name}'s turn (host)`}
          </button>
        </div>
      )}
    </section>
  );
}

/* ---------------- Immediate score reveal overlay ---------------- */

function scoreFeedback(score: number, entry: Entry | undefined): string {
  const band = score >= 90 ? "Nearly the original — the microphone is shook! 🤯"
    : score >= 75 ? "Star performance! The crowd goes mild-to-wild! 🌟"
    : score >= 60 ? "Strong echo! A little polish and it's a headline act. 🎤"
    : score >= 45 ? "Brave, bold, slightly banana — the spirit was 100%. 🍌"
    : score >= 25 ? "The original is in there… somewhere. Probably. 🔍"
    : "A bold reinterpretation. The original has filed a report. 📋";
  if (!entry?.components) return band;
  const measured = COMPONENT_LABELS
    .map(({ key, label }) => ({ label, v: entry.components?.[key] }))
    .filter((c): c is { label: string; v: number } => c.v !== null && c.v !== undefined);
  if (measured.length < 2) return band;
  const best = [...measured].sort((a, b) => b.v - a.v)[0];
  const weakest = [...measured].sort((a, b) => a.v - b.v)[0];
  return best && weakest && best.label !== weakest.label
    ? `${band} Best: ${best.label}. Work on: ${weakest.label}.`
    : band;
}

/**
 * The immediate post-performance result: shown to the whole room while
 * the performer is still at the mic, only after the server returns the
 * actual score. Animated count-up, progress bar, six-category
 * breakdown (25/25/15/15/10/10 by default), funny feedback, replay of
 * original vs take, then Continue → walk back → next performer.
 */
function ScoreReveal({ data, clip, session, isHost, onVibes, onPlayback, secondsLeft, serverNow, invalidate, onError,
  pending, analysisFailed, onRetry, onSynth }: {
  data: GameState; clip: Clip; session: Session; isHost: boolean;
  onVibes: (targetPlayerId: number) => void;
  onPlayback: (level: number, active: boolean) => void;
  secondsLeft: number | null; serverNow: number; invalidate: () => void;
  onError: (e: unknown) => void;
  pending: { blob: Blob; mime: string } | null;
  analysisFailed: boolean;
  onRetry: () => void; onSynth: () => void;
}) {
  const performer = data.players.find((p) => p.id === data.performerId);
  const entry = data.entries.find((e) => e.playerId === data.performerId);
  const score = entry?.scoreTotal ?? null;
  // Count-up derived from the server reveal timestamp, so every screen
  // counts together and it always lands on the real score.
  const shown = countUpValue(score ?? 0, serverNow - data.phaseStartedAt, 150, 1400);
  const [playingTake, setPlayingTake] = useState(false);
  const [playingOriginal, setPlayingOriginal] = useState(false);
  const [playLevel, setPlayLevel] = useState(0);
  useEffect(() => () => onPlayback(0, false), [onPlayback]);
  const [playError, setPlayError] = useState("");
  const [continuing, setContinuing] = useState(false);
  const iAmPerformer = data.performerId === data.meId;
  const canContinue = iAmPerformer || isHost;
  const weights = entry?.weightsUsed ?? data.weights;
  const expression: Expression = score === null ? "think"
    : score >= 85 ? "winner" : score >= 65 ? "laugh"
    : score >= 45 ? "idle" : score >= 25 ? "think" : "sleep";

  const playTake = () => {
    if (!entry?.audioUrl) return;
    unlockAudio();
    setPlayError("");
    setPlayingTake(true);
    playRecordedAudio(entry.audioUrl, {
      onDone: () => { setPlayingTake(false); setPlayLevel(0); onPlayback(0, false); },
      onError: (err) => { setPlayingTake(false); setPlayLevel(0); onPlayback(0, false); setPlayError(err.message); },
      onLevel: (level) => { setPlayLevel(level); onPlayback(level, true); },
    });
  };
  const playOriginal = () => {
    unlockAudio();
    setPlayError("");
    setPlayingOriginal(true);
    playClip(clip,
      () => { setPlayingOriginal(false); setPlayLevel(0); onPlayback(0, false); },
      (err) => { setPlayingOriginal(false); setPlayLevel(0); onPlayback(0, false); setPlayError(err.message); },
      undefined,
      (level) => { setPlayLevel(level); onPlayback(level, true); });
  };
  const continueTurn = async () => {
    setContinuing(true);
    try {
      await api.continueAfterReveal(session);
      invalidate();
    } catch (e) {
      onError(e);
      setContinuing(false);
    }
  };

  return (
    <div aria-live="polite">
      {score !== null && score >= 85 && <Confetti />}
      <p className="font-display text-sm font-extrabold uppercase tracking-[0.22em] text-[var(--sky)]">
        Voice match accuracy
      </p>
      <div className="mt-1 flex items-center justify-center gap-3">
        <div className={score !== null && score >= 65 ? "anim-react" : "anim-bob"}>
          <Character color={performer?.color ?? 0} size={64} seed={performer?.id}
            speaking={playingTake || playingOriginal}
            mouthOpen={playingTake || playingOriginal ? Math.max(0.05, playLevel) : undefined}
            expression={expression} crown={score !== null && score >= 85} />
        </div>
        <div className="text-left">
          <h3 className="font-display text-2xl font-extrabold leading-tight">
            {performer?.name}{iAmPerformer ? " (you)" : ""}
          </h3>
          {entry?.confidence && (
            <span className={`rounded-full px-2 py-0.5 text-xs font-black uppercase ${
              entry.confidence === "high" ? "bg-[#0d3d2c] text-[#3fe0b0]"
              : entry.confidence === "medium" ? "bg-[#4a3a05] text-[#ffd23f]"
              : "bg-[#4a1530] text-[#ffb3c0]"}`}>
              {entry.confidence} confidence
            </span>
          )}
        </div>
      </div>

      {score !== null ? (
        <>
          <p className="anim-pop font-display mt-1 leading-none" aria-label={`Score ${score} out of 100`}>
            <span className="text-7xl font-extrabold text-[var(--accent)]"
              style={{ textShadow: "0 4px 0 rgba(0,0,0,0.35)" }}>{shown}</span>
            <span className="text-3xl font-extrabold text-[var(--dim)]">/100</span>
          </p>
          <div className="mx-auto mt-3 h-4 max-w-md overflow-hidden rounded-full bg-[var(--bg)]"
            role="progressbar" aria-valuenow={score} aria-valuemin={0} aria-valuemax={100}
            aria-label="Voice match accuracy">
            <div className="h-full rounded-full"
              style={{
                width: `${shown}%`,
                background: `linear-gradient(90deg, var(--coral), var(--accent), var(--mint))`,
                transition: "width 90ms linear",
              }} />
          </div>
          <p className="mx-auto mt-3 max-w-md font-bold">{scoreFeedback(score, entry)}</p>
          <p className="mx-auto mt-2 max-w-md rounded-full bg-[var(--bg)] px-4 py-2 text-sm font-extrabold text-[var(--accent)]">
            Counts as {Math.round(score * data.multiplier)} pts (×{data.multiplier})
            + bonuses at round results
          </p>
          <div className="mx-auto mt-3 max-w-md rounded-2xl bg-[var(--bg)] px-3 py-1">
            <Waveform seed={`${clip.id}-${entry?.id ?? 0}`}
              playing={playingTake || playingOriginal}
              progress={playingTake || playingOriginal ? 0.65 : 0}
              color={playingOriginal ? "#4cc9f0" : "#ffd23f"}
              label="Playback waveform" />
          </div>

          {entry?.components ? (
            <div className="mx-auto mt-4 grid max-w-lg grid-cols-1 gap-x-5 gap-y-2 text-left min-[480px]:grid-cols-2">
              {COMPONENT_LABELS.map(({ key, label }, i) => {
                const v = entry.components?.[key];
                const w = weights[key];
                return (
                  <div key={key}>
                    <div className="flex items-baseline justify-between gap-2 text-sm">
                      <span className="font-bold text-[var(--dim)]">{label}</span>
                      <span className="font-display font-extrabold">
                        {v === null || v === undefined
                          ? <span className="italic text-[var(--dim)]">not measured</span>
                          : `${(v * w).toFixed(1)} / ${Math.round(w)}`}
                      </span>
                    </div>
                    <div className="mt-0.5 h-2.5 overflow-hidden rounded-full bg-[var(--bg)]">
                      {v !== null && v !== undefined && (
                        <div className="score-bar h-full rounded-full"
                          style={{
                            width: `${Math.round(v * 100)}%`,
                            background: PLAYER_COLORS[(performer?.color ?? 0) % PLAYER_COLORS.length],
                            transitionDelay: `${250 + i * 110}ms`,
                          }} />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="mt-3 font-bold italic text-[var(--dim)]">
              Category breakdown unavailable for this take.
            </p>
          )}
          {entry?.notes.map((note) => (
            <p key={note} className="mx-auto mt-2 max-w-md text-sm text-[var(--dim)]">{note}</p>
          ))}
        </>
      ) : (
        <>
          <p className="font-display mt-2 text-4xl font-extrabold text-[var(--coral)]">
            {entry ? "Couldn't measure that take" : "No take reached the judges"}
          </p>
          <p className="mx-auto mt-2 max-w-md text-[var(--dim)]">
            {entry
              ? "The analysis couldn't measure this recording reliably, so no score was invented for it."
              : `${performer?.name ?? "The performer"}'s recording never arrived, so there's nothing to score this turn.`}
            {iAmPerformer && pending
              ? " Your recording is still on this device — retry the analysis now."
              : ""}
          </p>
          {iAmPerformer && (pending || analysisFailed) && (
            <div className="mt-4 flex flex-wrap justify-center gap-3">
              {pending && (
                <button type="button" onClick={onRetry}
                  className="btn-party bg-[var(--mint)] px-7 py-3.5 text-lg text-[#053527]">
                  Retry analysis
                </button>
              )}
              <button type="button" onClick={onSynth}
                className="btn-party bg-[var(--accent)] px-7 py-3.5 text-lg text-[var(--on-accent)]">
                Send a silly synth echo
              </button>
            </div>
          )}
        </>
      )}

      {playError && (
        <p role="alert" className="mx-auto mt-3 max-w-md rounded-2xl bg-[var(--coral)] px-4 py-3 font-bold text-white">
          {playError}
        </p>
      )}
      <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
        {!iAmPerformer && performer && (
          <button type="button" onClick={() => onVibes(performer.id)}
            aria-label={`Send good vibes to ${performer.name}`}
            className="btn-party bg-[#ff7ac6] px-6 py-3 text-base text-[#3a0a24]">
            ✨ Good vibes (+2 bonus)
          </button>
        )}
        <button type="button" onClick={playOriginal}
          aria-label="Replay the original challenge voice"
          className="btn-party bg-[var(--surface-2)] px-6 py-3 text-base">
          {playingOriginal ? "♪ Original…" : "▶ Original"}
        </button>
        {entry?.audioUrl && (
          <button type="button" onClick={playTake}
            aria-label={`Replay ${performer?.name ?? "the performer"}'s recording`}
            className="btn-party bg-[var(--accent)] px-6 py-3 text-base text-[var(--on-accent)]">
            {playingTake ? "♪ Playing…" : `▶ ${performer?.name ?? "Performer"}`}
          </button>
        )}
        {canContinue ? (
          <button type="button" onClick={() => void continueTurn()} disabled={continuing}
            className="btn-party bg-[var(--coral)] px-7 py-3 text-lg text-white">
            {continuing ? "Walking back…" : "Continue ▶"}
          </button>
        ) : (
          <span className="font-bold text-[var(--dim)]">
            {performer?.name} walks back in {secondsLeft ?? "a few"}s…
          </span>
        )}
      </div>
    </div>
  );
}

/* ---------------- Automatic scoring + results ---------------- */

function ScoringPanel({ data, session, isHost, serverNow, onAdvance, advancing, onError, invalidate }: {
  data: GameState; clip: Clip; session: Session; isHost: boolean; serverNow: number;
  onAdvance: () => void; advancing: boolean;
  onError: (e: unknown) => void; invalidate: () => void;
}) {
  const analyzingRef = useRef<Set<number>>(new Set());
  const unscored = data.entries.filter((e) => e.scoreTotal === null);
  const scoredCount = data.entries.length - unscored.length;
  const elapsed = serverNow - data.phaseStartedAt;

  // Bot takes are scored by the server from their stored audio; this
  // client only triggers that derivation. Nobody scores another human.
  // Host goes first; after 10s anyone present may trigger bot scoring.
  useEffect(() => {
    if (!unscored.length) return;
    if (!isHost && elapsed < 10_000) return;
    for (const entry of unscored) {
      const owner = data.players.find((p) => p.id === entry.playerId);
      if (!owner?.isBot) continue;
      if (analyzingRef.current.has(entry.id)) continue;
      analyzingRef.current.add(entry.id);
      void api.submitScore({ ...session, recordingId: entry.id })
        .then(invalidate)
        .catch((e) => { analyzingRef.current.delete(entry.id); onError(e); });
    }
  }, [unscored, isHost, elapsed, data.players, session, invalidate, onError]);

  return (
    <section className="anim-pop mt-4 rounded-[var(--radius)] bg-[var(--surface)] p-5 text-center">
      <h3 className="font-display text-3xl font-extrabold">Final judging… 🎧</h3>
      <p className="mx-auto mt-1 max-w-md text-[var(--dim)]">
        Every score already revealed on stage; finishing any leftover
        analysis before the round ranking.
      </p>
      <ul className="mx-auto mt-4 max-w-sm space-y-2 text-left">
        {data.entries.map((e) => (
          <li key={e.id} className="flex items-center gap-3 rounded-2xl bg-[var(--bg)] px-3 py-2">
            <Character color={e.playerColor} size={38}
              expression={e.scoreTotal !== null ? "laugh" : "think"} />
            <span className="min-w-0 flex-1 truncate font-extrabold">{e.playerName}</span>
            <span className={`font-display font-extrabold ${e.scoreTotal !== null ? "text-[var(--mint)]" : "text-[var(--dim)]"}`}>
              {e.scoreTotal !== null ? "Scored ✓" : "Analyzing…"}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-3 font-bold text-[var(--dim)]">{scoredCount}/{data.entries.length} scored</p>
      {isHost && (
        <button type="button" onClick={onAdvance} disabled={advancing}
          className="btn-party mt-3 bg-[var(--surface-2)] px-6 py-2.5 text-base">
          Reveal results now
        </button>
      )}
    </section>
  );
}

const COMPONENT_LABELS: { key: keyof ScoreWeights; label: string }[] = [
  { key: "content", label: "Speech content" },
  { key: "pronunciation", label: "Pronunciation" },
  { key: "timing", label: "Timing & rhythm" },
  { key: "pitch", label: "Pitch & intonation" },
  { key: "delivery", label: "Vocal delivery" },
  { key: "similarity", label: "Overall similarity" },
];

/**
 * Animated count from 0 to the real score, derived from elapsed time
 * since the server published the phase — no local timer to throttle,
 * and every client shows the same number at the same moment.
 */
function countUpValue(target: number, elapsedMs: number, delayMs: number, durationMs = 900): number {
  const p = Math.max(0, Math.min(1, (elapsedMs - delayMs) / durationMs));
  return Math.round(target * (1 - (1 - p) ** 3));
}

function ScoreCard({ entry, rank, isWinner, delay, elapsedMs, onPlayOriginal, playingOriginal, onVibes, vibes }: {
  entry: Entry; rank: number; isWinner: boolean; delay: number; elapsedMs: number;
  onPlayOriginal: () => void; playingOriginal: boolean;
  onVibes: (targetPlayerId: number) => void; vibes: number;
}) {
  const [playing, setPlaying] = useState(false);
  const [playLevel, setPlayLevel] = useState(0);
  const [playError, setPlayError] = useState("");
  const shown = countUpValue(entry.scoreTotal ?? 0, elapsedMs, delay);
  const play = () => {
    if (!entry.audioUrl) return;
    unlockAudio();
    setPlayError("");
    setPlaying(true);
    playRecordedAudio(entry.audioUrl, {
      onDone: () => { setPlaying(false); setPlayLevel(0); },
      onError: (err) => { setPlaying(false); setPlayLevel(0); setPlayError(err.message); },
      onLevel: setPlayLevel,
    });
  };
  return (
    <article className={`anim-pop rounded-[var(--radius)] p-4 ${isWinner
      ? "bg-[#4a3a05] outline outline-4 outline-[var(--accent)]" : "bg-[var(--surface)]"}`}
      style={{ animationDelay: `${delay}ms` }}>
      <div className="flex items-center gap-3">
        <span className="font-display w-9 shrink-0 text-center text-2xl font-extrabold text-[var(--accent)]">
          {rank}
        </span>
        <div className={playing ? "anim-wiggle" : isWinner ? "anim-bob" : ""}>
          <Character color={entry.playerColor} size={58} seed={entry.playerId}
            speaking={playing} mouthOpen={playing ? Math.max(0.05, playLevel) : undefined}
            expression={isWinner ? "winner" : playing ? "sing" : "idle"} crown={isWinner} />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="font-display truncate text-xl font-extrabold">
            {entry.playerName}{entry.isMine ? " (you)" : ""}
            {isWinner ? " 🏆" : ""}
          </h3>
          <p className="text-sm font-bold text-[var(--dim)]">
            Voice match{" "}
            <span className="font-display text-2xl font-extrabold text-[var(--accent)]">{shown}</span>
            /100
            {entry.confidence && (
              <span className={`ml-2 rounded-full px-2 py-0.5 text-xs font-black uppercase ${
                entry.confidence === "high" ? "bg-[#0d3d2c] text-[#3fe0b0]"
                : entry.confidence === "medium" ? "bg-[#4a3a05] text-[#ffd23f]"
                : "bg-[#4a1530] text-[#ffb3c0]"}`}>
                {entry.confidence} confidence
              </span>
            )}
          </p>
          <p className="mt-1 flex flex-wrap gap-1.5 text-xs font-black">
            <span className="rounded-full bg-[var(--bg)] px-2.5 py-1 text-[var(--mint)]">
              +{entry.earned ?? entry.scoreTotal ?? 0} pts earned
            </span>
            {entry.multiplier !== null && entry.multiplier > 1 && (
              <span className="rounded-full bg-[var(--bg)] px-2.5 py-1 text-[var(--accent)]">
                {entry.scoreTotal ?? 0} × {entry.multiplier} multiplier
              </span>
            )}
            {!!entry.bonus && (
              <span className="rounded-full bg-[var(--bg)] px-2.5 py-1 text-[#ff7ac6]">
                +{entry.bonus} bonus{isWinner ? " · top mimic" : ""}{(entry.scoreTotal ?? 0) >= 85 ? " · star" : ""}
              </span>
            )}
            <span className="rounded-full bg-[var(--bg)] px-2.5 py-1 text-[var(--sky)]">
              Cumulative {entry.cumulative} pts
            </span>
            <span className="rounded-full bg-[var(--bg)] px-2.5 py-1 text-[var(--dim)]">
              ✨ {vibes} good vibes
            </span>
          </p>
        </div>
      </div>
      <div className="mt-2 rounded-2xl bg-[var(--bg)] px-3 py-1">
        <Waveform seed={`take-${entry.id}`} playing={playing || playingOriginal}
          progress={playing || playingOriginal ? 0.65 : 0}
          color={PLAYER_COLORS[entry.playerColor % PLAYER_COLORS.length]}
          label={`Playback waveform for ${entry.playerName}`} />
      </div>

      {entry.components ? (
        <div className="mt-3 space-y-1.5">
          {COMPONENT_LABELS.map(({ key, label }) => {
            const v = entry.components?.[key];
            const w = entry.weightsUsed?.[key];
            return (
              <div key={key} className="flex items-center gap-2 text-sm">
                <span className="w-36 shrink-0 font-bold text-[var(--dim)]">{label}</span>
                {v === null || v === undefined ? (
                  <span className="font-bold italic text-[var(--dim)]">not measured</span>
                ) : (
                  <>
                    <span className="h-3 min-w-0 flex-1 overflow-hidden rounded-full bg-[var(--bg)]">
                      <span className="score-bar block h-full rounded-full"
                        style={{
                          width: `${Math.round(v * 100)}%`,
                          background: PLAYER_COLORS[entry.playerColor % PLAYER_COLORS.length],
                          transitionDelay: `${delay + 150}ms`,
                        }} />
                    </span>
                    <span className="w-24 shrink-0 text-right font-display font-extrabold">
                      {w !== undefined
                        ? `${(v * w).toFixed(1)} / ${Math.round(w)} pts`
                        : `${Math.round(v * 100)}%`}
                    </span>
                  </>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <p className="mt-2 font-bold italic text-[var(--dim)]">
          This performance could not be analyzed, so it scored 0 — no number was invented.
        </p>
      )}
      {entry.notes.map((note) => (
        <p key={note} className="mt-1 text-sm text-[var(--dim)]">{note}</p>
      ))}
      {playError && (
        <p role="alert" className="mt-2 rounded-2xl bg-[var(--coral)] px-3 py-2 font-bold text-white">{playError}</p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={play}
          aria-label={`Play ${entry.playerName}'s performance`}
          className="btn-party bg-[var(--accent)] px-5 py-2.5 text-base text-[var(--on-accent)]">
          {playing ? "♪ Playing…" : `▶ ${entry.playerName}`}
        </button>
        <button type="button" onClick={onPlayOriginal}
          aria-label="Play the original challenge voice"
          className="btn-party bg-[var(--surface-2)] px-5 py-2.5 text-base">
          {playingOriginal ? "♪ Original…" : "▶ Original"}
        </button>
        {!entry.isMine && (
          <button type="button" onClick={() => onVibes(entry.playerId)}
            aria-label={`Send good vibes to ${entry.playerName}`}
            className="btn-party bg-[#ff7ac6] px-5 py-2.5 text-base text-[#3a0a24]">
            ✨ Good vibes
          </button>
        )}
      </div>
    </article>
  );
}

function ResultsPanel({ data, clip, isHost, secondsLeft, serverNow, onAdvance, advancing, onVibes }: {
  data: GameState; clip: Clip; isHost: boolean; secondsLeft: number | null;
  onVibes: (targetPlayerId: number) => void;
  serverNow: number;
  onAdvance: () => void; advancing: boolean;
}) {
  const [playingOriginal, setPlayingOriginal] = useState(false);
  useEffect(() => () => { cancelSpeech(); }, []);
  const playOriginal = () => {
    unlockAudio();
    setPlayingOriginal(true);
    playClip(clip, () => setPlayingOriginal(false), () => setPlayingOriginal(false));
  };
  const ranked = [...data.entries].sort(
    (a, b) => (b.scoreTotal ?? 0) - (a.scoreTotal ?? 0) || a.id - b.id,
  );
  const missing = data.turnOrder
    .map((id) => data.players.find((p) => p.id === id))
    .filter((p): p is Player => !!p && !data.entries.some((e) => e.playerId === p.id));
  const rankOf = (score: number) =>
    1 + ranked.filter((e) => (e.scoreTotal ?? 0) > score).length;

  return (
    <section className="anim-pop mt-4">
      {data.winners.length > 0 && <Confetti />}
      <div className="mb-3 rounded-[var(--radius)] bg-[var(--surface)] p-4 text-center">
        <h3 className="font-display text-2xl font-extrabold">
          Round {data.round} results {data.round >= data.totalRounds ? "🏁" : ""}
        </h3>
        <p className="text-sm font-bold text-[var(--dim)]">
          Score × {data.multiplier} multiplier + bonuses (top mimic +10 · 85+ star +5 ·
          good vibes sent before results +2 each) = cumulative points.
          Tap ▶ on any card to play back the take vs the original.
        </p>
      </div>
      {ranked.length === 0 ? (
        <div className="rounded-[var(--radius)] bg-[var(--surface)] p-6 text-center">
          <Character color={5} size={96} expression="sleep" />
          <h3 className="font-display mt-2 text-2xl font-extrabold">Silence on stage…</h3>
          <p className="mt-1 text-[var(--dim)]">Nobody performed this round, so no points. Next challenge coming up.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {ranked.map((entry, i) => (
            <ScoreCard key={entry.id} entry={entry}
              rank={rankOf(entry.scoreTotal ?? 0)}
              isWinner={data.winners.includes(entry.playerId)}
              delay={i * 220} elapsedMs={serverNow - data.phaseStartedAt}
              onVibes={onVibes}
              vibes={data.players.find((p) => p.id === entry.playerId)?.vibes ?? 0}
              onPlayOriginal={playOriginal} playingOriginal={playingOriginal} />
          ))}
          {missing.map((p) => (
            <div key={p.id} className="flex items-center gap-3 rounded-[var(--radius)] bg-[var(--surface)] p-4 opacity-70">
              <Character color={p.color} size={46} expression="sleep" />
              <p className="font-extrabold">{p.name} <span className="font-bold text-[var(--dim)]">— no performance this round · 0/100</span></p>
            </div>
          ))}
        </div>
      )}
      <Leaderboard players={data.players} meId={data.meId} title="Leaderboard (cumulative)" />
      {isHost ? (
        <button type="button" onClick={onAdvance} disabled={advancing}
          className="btn-party mt-5 w-full bg-[var(--coral)] py-4 text-2xl text-white">
          {data.round >= data.totalRounds ? "See the final results" : `Start round ${data.round + 1}`}
        </button>
      ) : (
        <p className="mt-5 text-center font-bold text-[var(--dim)]">
          {data.round >= data.totalRounds ? "Final results coming up…" : `Round ${data.round + 1} starts in ${secondsLeft ?? "a few"}s…`}
        </p>
      )}
    </section>
  );
}

const REACTION_EMOJI: Record<string, string> = {
  laugh: "😂", fire: "🔥", clap: "👏", wow: "😮",
  vibes: "✨", tomato: "🍅", micdrop: "🎤", banana: "🍌",
};
const REACTION_LABEL: Record<string, string> = {
  laugh: "laughing", fire: "fire", clap: "clapping", wow: "wow",
  vibes: "good vibes", tomato: "tomato", micdrop: "mic drop", banana: "banana",
};

function ReactionsBar({ reactions, players, onReact, busy }: {
  reactions: GameState["reactions"]; players: Player[];
  onReact: (kind: ReactionKind) => void; busy: boolean;
}) {
  return (
    <div className="relative mt-3">
      <div className="pointer-events-none absolute -top-2 right-1 z-10 flex flex-col items-end gap-1" aria-live="polite">
        {reactions.slice(-5).map((r) => (
          <span key={r.id} className="anim-pop rounded-full bg-[var(--surface-2)] px-2.5 py-1 text-sm font-extrabold shadow">
            {REACTION_EMOJI[r.kind]} {r.playerName}
            {r.kind === "vibes" && r.targetPlayerId
              ? ` → ${players.find((p) => p.id === r.targetPlayerId)?.name ?? ""} ✨` : ""}
          </span>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Send a funny reaction">
        <span className="text-sm font-extrabold text-[var(--dim)]">React:</span>
        {(["laugh", "fire", "clap", "wow", "tomato", "micdrop", "banana"] as const).map((kind) => (
          <button key={kind} type="button" disabled={busy} onClick={() => onReact(kind)}
            aria-label={`Send ${REACTION_LABEL[kind]} reaction`}
            title={REACTION_LABEL[kind]}
            className="btn-party flex h-11 w-11 items-center justify-center bg-[var(--surface)] text-xl">
            {REACTION_EMOJI[kind]}
          </button>
        ))}
        <span className="text-xs font-bold text-[var(--dim)]">✨ vibes = tap a performer's Good vibes button</span>
      </div>
    </div>
  );
}

/* ---------------- Leaderboard / finale / strip ---------------- */

function Leaderboard({ players, meId, title, showRounds = false }: {
  players: Player[]; meId: number; title: string; showRounds?: boolean;
}) {
  const sorted = [...players].sort((a, b) => b.score - a.score || a.id - b.id);
  const rankOf = (score: number) => 1 + sorted.filter((p) => p.score > score).length;
  return (
    <section className="mt-5 rounded-[var(--radius)] bg-[var(--surface)] p-5">
      <h3 className="font-display text-2xl font-extrabold">{title}</h3>
      <ol className="mt-3 space-y-2">
        {sorted.map((p) => {
          const rank = rankOf(p.score);
          const isTop = rank === 1 && p.score > 0;
          return (
            <li key={p.id} className={`rounded-2xl px-3 py-2 ${isTop
              ? "bg-[#4a3a05] outline outline-2 outline-[var(--accent)]" : "bg-[var(--bg)]"}`}>
              <div className="flex items-center gap-3">
                <span className="font-display w-8 text-center text-xl font-extrabold text-[var(--accent)]">
                  {rank}{isTop ? " 🏆" : ""}
                </span>
                <Character color={p.color} size={42} expression={isTop ? "winner" : "idle"} crown={isTop} />
                <span className="min-w-0 flex-1 truncate font-extrabold">
                  {p.name}{p.id === meId ? " (you)" : ""}
                  <span className="ml-2 rounded-full bg-[var(--surface-2)] px-2 py-0.5 text-[11px] font-black text-[var(--sky)]">
                    Lv {p.playerLevel}
                  </span>
                  <span className="ml-1 text-xs font-bold text-[#ff7ac6]">✨{p.vibes}</span>
                </span>
                <span className="font-display text-xl font-extrabold">{p.score} pts</span>
              </div>
              {showRounds && p.roundScores.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1.5 pl-11" aria-label={`${p.name}'s round scores`}>
                  {[...p.roundScores].sort((a, b) => a.round - b.round).map((r) => (
                    <span key={r.round}
                      className="rounded-full bg-[var(--surface-2)] px-2 py-0.5 text-xs font-extrabold">
                      R{r.round} · {r.score}/100{r.earned !== undefined ? ` · +${r.earned} pts` : ""}{r.bonus ? ` (incl. +${r.bonus} bonus)` : ""}
                    </span>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function Finale({ data, isHost, meId, onPlayAgain, restarting, onLeave }: {
  data: GameState; isHost: boolean; meId: number;
  onPlayAgain: () => void; restarting: boolean; onLeave: () => void;
}) {
  const sorted = [...data.players].sort((a, b) => b.score - a.score || a.id - b.id);
  const top = sorted[0];
  const champions = top ? sorted.filter((p) => p.score === top.score && top.score > 0) : [];
  return (
    <section className="anim-pop mt-6 text-center">
      <Confetti />
      <div className="flex items-end justify-center gap-2" aria-hidden="true">
        {champions.map((p) => (
          <div key={p.id} className="anim-bob">
            <Character color={p.color} size={124} expression="winner" crown />
          </div>
        ))}
        {champions.length === 0 && <Character color={1} size={110} expression="laugh" />}
      </div>
      <h2 className="font-display mt-2 text-4xl font-extrabold leading-tight">
        {champions.length === 1
          ? `${champions[0]?.name} wins Mimic Party!`
          : champions.length > 1
          ? `It's a tie: ${champions.map((p) => p.name).join(" & ")}!`
          : "What a party!"}
      </h2>
      <p className="mt-2 text-[var(--dim)]">
        {data.totalRounds} rounds of glorious echoes — {themeTitle(data.theme)} theme,
        {levelTitle(data.level)} level, multipliers and bonuses included.
        All temporary recordings have been deleted.
      </p>
      <Leaderboard players={data.players} meId={meId} title="Final leaderboard" showRounds />
      <div className="mt-6 space-y-3">
        {isHost && (
          <button type="button" onClick={onPlayAgain} disabled={restarting}
            className="btn-party w-full bg-[var(--coral)] py-4 text-2xl text-white">
            {restarting ? "Resetting the stage…" : "Play again with this room"}
          </button>
        )}
        <button type="button" onClick={onLeave}
          className="btn-party w-full bg-[var(--surface-2)] py-3.5 text-lg">
          Leave room
        </button>
        {!isHost && <p className="text-sm text-[var(--dim)]">The host can start another game in this room.</p>}
      </div>
    </section>
  );
}
