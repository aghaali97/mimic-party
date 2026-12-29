/* Living-room performance stage (reference-inspired, original art):
 * warm burgundy wall, hanging bulbs, shelf plants + string lights,
 * pink GOOD VIBES ONLY neon, red armchair, speakers, green sofa,
 * wooden plank floor, centre microphone. HUD: round/phase box
 * top-left, tilted player score cards across the top, room code +
 * fullscreen + leave top-right, big score bottom-centre on reveal.
 * Character movement is interpolated from server timestamps, so
 * every player's screen shows the same walk/perform/walk-back. */

import { useEffect, useState, type CSSProperties } from "react";
import { Character, PLAYER_COLORS, type Expression } from "./characters";
import { api, type ApiResponse } from "./api";

type GameState = ApiResponse<typeof api, "getState">;

const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Seat position (percent): a line across the living-room floor,
 *  edges a touch closer to camera than the middle. */
function seatPos(i: number, n: number): { x: number; y: number } {
  // Reference five-formation: one even line across the back of the
  // floor, centre player directly behind the mic. Other counts keep
  // the same wide spacing (never squeezed to the edges).
  const rows: Record<number, number[]> = {
    1: [50], 2: [38, 62], 3: [32, 50, 68], 4: [29, 43, 57, 71],
    5: [26, 38, 50, 62, 74], 6: [21, 32.5, 44, 56, 67.5, 79],
    7: [18, 28.5, 39, 50, 61, 71.5, 82],
    8: [15, 25, 35, 45, 55, 65, 75, 85],
  };
  return { x: rows[n]?.[i] ?? 50, y: 68 };
}
const MIC_POS = { x: 45.5, y: 81 };
const MIC_STAND_POS = { x: 50, y: 81 };

function countUpValue(target: number, elapsedMs: number, delayMs: number, durationMs = 1400): number {
  const p = Math.max(0, Math.min(1, (elapsedMs - delayMs) / durationMs));
  return Math.round(target * (1 - (1 - p) ** 3));
}

/* ---------------- Living-room furniture (original shapes) ---------------- */

function Plant({ className, style }: { className?: string; style?: CSSProperties }) {
  return (
    <svg viewBox="0 0 80 100" className={className} style={style} aria-hidden="true">
      <path d="M40 62 q-26 -8 -30 -38 q20 2 28 24 q2 -26 16 -36 q6 24 -6 40 q14 -18 28 -16 q-6 24 -28 30 Z"
        fill="#2e7d4f" stroke="#1d5233" strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M40 62 q-14 -16 -12 -34 M40 62 q0 -24 8 -40 M40 62 q16 -12 26 -14"
        stroke="#3fae6a" strokeWidth="3" fill="none" strokeLinecap="round" />
      <path d="M24 64 h32 l-4 30 q-1 6 -7 6 h-10 q-6 0 -7 -6 Z" fill="#c9b8a3"
        stroke="#8a755c" strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M24 64 h32 l-1 8 h-30 Z" fill="#a89074" />
    </svg>
  );
}

function Armchair({ className, style }: { className?: string; style?: CSSProperties }) {
  return (
    <svg viewBox="0 0 120 130" className={className} style={style} aria-hidden="true">
      <path d="M28 118 v-52 q0 -44 32 -44 q32 0 32 44 v52 Z" fill="#d92b3a"
        stroke="#8f1622" strokeWidth="3" strokeLinejoin="round" />
      <path d="M38 112 v-46 q0 -34 22 -34 q22 0 22 34 v46 Z" fill="#e8384a" />
      {[[48, 52], [62, 46], [74, 54], [50, 70], [66, 66], [56, 84], [72, 84]].map(([x = 0, y = 0]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="3" fill="#ffd23f" />
      ))}
      <path d="M14 118 v-30 q0 -14 14 -14 q12 0 12 14 v30 Z M80 118 v-30 q0 -14 12 -14 q14 0 14 14 v30 Z"
        fill="#c22130" stroke="#8f1622" strokeWidth="3" strokeLinejoin="round" />
      <rect x="30" y="96" width="60" height="16" rx="7" fill="#f04a5a" stroke="#8f1622" strokeWidth="2.5" />
      <path d="M24 118 l-4 9 M96 118 l4 9" stroke="#d9a441" strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}

function Sofa({ className, style }: { className?: string; style?: CSSProperties }) {
  return (
    <svg viewBox="0 0 170 110" className={className} style={style} aria-hidden="true">
      <rect x="18" y="26" width="134" height="52" rx="16" fill="#3d6b35" stroke="#274a21" strokeWidth="3" />
      <rect x="30" y="34" width="52" height="38" rx="10" fill="#4a7f41" />
      <rect x="88" y="34" width="52" height="38" rx="10" fill="#4a7f41" />
      <path d="M6 100 v-34 q0 -16 16 -16 q14 0 14 16 v34 Z M134 100 v-34 q0 -16 14 -16 q16 0 16 16 v34 Z"
        fill="#355e2d" stroke="#274a21" strokeWidth="3" strokeLinejoin="round" />
      <rect x="28" y="72" width="114" height="20" rx="9" fill="#558c4a" stroke="#274a21" strokeWidth="2.5" />
      <rect x="104" y="46" width="30" height="30" rx="7" fill="#e84393" stroke="#a61e63" strokeWidth="2.5"
        transform="rotate(8 119 61)" />
      <path d="M26 100 l-3 8 M144 100 l3 8" stroke="#5a3a1a" strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}

function Speaker({ className, style }: { className?: string; style?: CSSProperties }) {
  return (
    <svg viewBox="0 0 70 120" className={className} style={style} aria-hidden="true">
      <rect x="4" y="4" width="62" height="112" rx="9" fill="#7a4a2b" stroke="#4a2a14" strokeWidth="3" />
      <rect x="14" y="10" width="46" height="100" rx="7" fill="#8ec9e8" stroke="#4a7a9e" strokeWidth="2.5" />
      <circle cx="37" cy="38" r="13" fill="#3a4a5a" stroke="#1d2833" strokeWidth="3" />
      <circle cx="37" cy="38" r="5.5" fill="#5a7186" />
      <circle cx="37" cy="84" r="18" fill="#3a4a5a" stroke="#1d2833" strokeWidth="3" />
      <circle cx="37" cy="84" r="8" fill="#5a7186" />
    </svg>
  );
}

function CoffeeTable({ className, style }: { className?: string; style?: CSSProperties }) {
  return (
    <svg viewBox="0 0 130 70" className={className} style={style} aria-hidden="true">
      <ellipse cx="65" cy="20" rx="60" ry="13" fill="#8a5a2b" stroke="#5a3418" strokeWidth="3" />
      <ellipse cx="65" cy="16" rx="52" ry="10" fill="#a06a35" />
      <path d="M22 26 l6 38 M108 26 l-6 38" stroke="#6b4423" strokeWidth="7" strokeLinecap="round" />
      <rect x="86" y="2" width="9" height="12" rx="2" fill="#7fb069" stroke="#4a6b3a" strokeWidth="2" />
      <circle cx="90.5" cy="-1" r="3.4" fill="#ffd23f" />
    </svg>
  );
}

function MicStand({ active, level }: { active: boolean; level: number }) {
  return (
    <div className="mic-stand pointer-events-none absolute z-20" style={{
      left: `${MIC_STAND_POS.x}%`, top: `${MIC_STAND_POS.y + 2}%`,
    }} aria-hidden="true">
      <svg width="21" height="74" viewBox="0 0 48 142" className={active ? "anim-mic-glow" : undefined}>
        <defs>
          <linearGradient id="micGold" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#b8860b" />
            <stop offset="0.35" stopColor="#ffd23f" />
            <stop offset="0.6" stopColor="#fff3b0" />
            <stop offset="1" stopColor="#c99612" />
          </linearGradient>
        </defs>
        {active && <circle cx="24" cy="24" r={20 + level * 11} fill="none"
          stroke="#ffb52e" strokeWidth="2" opacity={0.25 + level * 0.45} />}
        <rect x="12" y="3" width="24" height="40" rx="12" fill="url(#micGold)"
          stroke="#7a5a05" strokeWidth="2.5" />
        <path d="M15 13 h18 M14 20 h20 M14 27 h20 M15 34 h18" stroke="#7a5a05"
          strokeWidth="2.4" strokeLinecap="round" />
        <path d="M24 6 v34" stroke="#7a5a05" strokeWidth="2" />
        <rect x="18" y="43" width="12" height="10" rx="3" fill="url(#micGold)" stroke="#7a5a05" strokeWidth="2" />
        <rect x="22.4" y="53" width="3.2" height="74" fill="#3a2a1a" />
        <path d="M26 58 q12 20 3 40 q-5 12 2 22" fill="none" stroke="#241447" strokeWidth="2.2" />
        <ellipse cx="24" cy="133" rx="17" ry="6" fill="url(#micGold)" stroke="#7a5a05" strokeWidth="2" />
      </svg>
    </div>
  );
}

/* ---------------- Stage + HUD ---------------- */

function phaseLabel(data: GameState): string {
  if (data.phase === "lobby") return "READY CHECK";
  if (data.phase === "finished") return "FINAL RESULTS";
  if (data.phase === "listen") return "LISTEN";
  if (data.phase === "scoring") return "JUDGING";
  if (data.phase === "results") return "PLAYBACK · RESULTS";
  switch (data.turnStage) {
    case "walk-in": return "COUNTDOWN";
    case "record": return "PERFORMING";
    case "analyzing": return "JUDGING";
    case "reveal": return "PLAYBACK";
    default: return "TAKING A BOW";
  }
}

export function StageScene({ data, serverNow, micLevel, playbackLevel = 0, playbackActive = false,
  onLeave, leaving, isFullscreen, onToggleFullscreen }: {
  data: GameState; serverNow: number; micLevel: number;
  /** Loudness of audio playing on this device (original / replay). */
  playbackLevel?: number; playbackActive?: boolean;
  onLeave: () => void; leaving: boolean;
  isFullscreen: boolean; onToggleFullscreen: () => void;
}) {
  const stagePlayers = data.players.filter((p) => !p.spectator);
  const performer = data.players.find((p) => p.id === data.performerId);
  const recording = data.phase === "perform" && data.turnStage === "record";
  const analyzing = data.phase === "perform" && data.turnStage === "analyzing";
  const revealing = data.phase === "perform" && data.turnStage === "reveal";
  const revealScore = revealing ? performer?.roundScore ?? null : null;
  const span = data.phaseEndsAt && data.phaseEndsAt > data.phaseStartedAt
    ? data.phaseEndsAt - data.phaseStartedAt : 1;
  const progress = Math.max(0, Math.min(1, (serverNow - data.phaseStartedAt) / span));
  const iAmPerformer = data.performerId === data.meId;
  // Watchers can't hear the live mic, so their mouth/waveform is a
  // lively simulation; the performer sees their real voice level.
  const simLevel = recording
    ? 0.45 + 0.35 * Math.sin(serverNow / 130) * Math.sin(serverNow / 47 + 1.7)
    : 0;
  const replaySpeaking = revealing && playbackActive;
  const voiceLevel = recording
    ? (iAmPerformer ? micLevel : Math.max(0.08, simLevel))
    : replaySpeaking ? playbackLevel : 0;
  const nextId = data.phase === "perform" ? data.turnOrder[data.turnIndex + 1] : undefined;
  const readyCount = data.players.filter((p) => p.ready).length;
  const winnerScore = data.phase === "results" && data.winners.length
    ? Math.max(...data.players.filter((p) => data.winners.includes(p.id))
        .map((p) => p.roundScore ?? 0))
    : null;
  const bigScore = revealing && revealScore !== null
    ? countUpValue(revealScore, serverNow - data.phaseStartedAt, 150)
    : winnerScore;
  const bigScoreName = revealing
    ? performer?.name
    : data.players.filter((p) => data.winners.includes(p.id)).map((p) => p.name).join(" & ");

  return (
    <section aria-label="Living-room performance stage"
      className="relative h-full w-full overflow-hidden"
      style={{
        background: "radial-gradient(900px 420px at 50% 18%, rgba(255,176,92,0.30), transparent 62%), linear-gradient(to bottom, #3d1a24 0%, #572631 30%, #63323a 51%, #5a3418 51.4%, #3d220e 100%)",
      }}>
      {/* warm wall panelling */}
      <div aria-hidden="true" className="absolute inset-x-0 top-0 h-[52%] opacity-35"
        style={{ background: "repeating-linear-gradient(90deg, transparent 0 72px, rgba(0,0,0,0.28) 72px 76px)" }} />
      <div aria-hidden="true" className="absolute inset-x-0 top-[51%] h-[3px] bg-[#2e1a10] opacity-70" />
      {/* hanging bulbs */}
      {[16, 50, 84].map((x) => (
        <div key={x} aria-hidden="true" className="absolute top-0 flex flex-col items-center"
          style={{ left: `${x}%`, transform: "translateX(-50%)" }}>
          <div className="h-9 w-[2px] bg-[#2e1a10]" />
          <div className="h-3.5 w-3.5 rounded-full bg-[#ffe9a3]"
            style={{ boxShadow: "0 0 18px 7px rgba(255,214,110,0.55)" }} />
        </div>
      ))}
      {/* shelf with plants + string lights, left wall */}
      <div aria-hidden="true" className="absolute left-[1%] top-[19%] w-[19%] max-w-[210px]">
        <div className="flex items-end gap-1 px-1">
          <Plant className="w-[42%]" />
          <Plant className="w-[30%] opacity-90" />
        </div>
        <div className="h-[5px] rounded bg-[#8a6a4a] shadow-[0_3px_6px_rgba(0,0,0,0.4)]" />
        <svg viewBox="0 0 120 44" className="w-full" aria-hidden="true">
          <path d="M2 2 q30 26 58 18 q30 -8 58 14" fill="none" stroke="#3a2410" strokeWidth="2" />
          {[10, 30, 52, 74, 96, 112].map((x, i) => (
            <circle key={x} cx={x} cy={[14, 22, 22, 16, 22, 30][i]} r="3.6" fill="#ffd76e"
              style={{ filter: "drop-shadow(0 0 5px rgba(255,205,80,0.95))" }} />
          ))}
        </svg>
      </div>
      {/* neon sign */}
      <p aria-hidden="true" className="neon-sign absolute left-[2.5%] top-[27%] z-[2] -rotate-6 font-display font-extrabold leading-[1.02]">
        GOOD<br />VIBES<br />ONLY
      </p>
      {/* wall logo, our own branding */}
      <p aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-[23%] z-[1] text-center font-display font-extrabold leading-none"
        style={{ fontSize: "clamp(18px, 3.6vw, 36px)", textShadow: "0 3px 0 rgba(0,0,0,0.45), 0 0 26px rgba(255,150,60,0.35)" }}>
        <span className="text-[#ffb52e]">MIMIC</span>{" "}
        <span className="text-[#ff4d7e]">PARTY</span>
      </p>

      {/* wooden plank floor with perspective seams */}
      <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[49%]"
        style={{
          backgroundImage:
            "linear-gradient(to bottom, rgba(255,196,110,0.30), rgba(70,32,6,0.42) 78%)," +
            "repeating-linear-gradient(90deg, #a86428 0 68px, #7c451a 68px 71px, #b26e2e 71px 139px, #7c451a 139px 142px)",
        }} />
      <svg aria-hidden="true" viewBox="0 0 100 46" preserveAspectRatio="none"
        className="absolute inset-x-0 bottom-0 h-[49%] w-full">
        {[-30, -8, 12, 30, 44, 56, 70, 88, 108, 130].map((x) => (
          <line key={x} x1={50 + (x - 50) * 0.32} y1="0" x2={x} y2="46"
            stroke="rgba(66,32,8,0.55)" strokeWidth="0.55" />
        ))}
        {[9, 20, 33].map((y) => (
          <line key={y} x1="0" y1={y} x2="100" y2={y} stroke="rgba(66,32,8,0.35)" strokeWidth="0.45" />
        ))}
      </svg>
      {/* muted side rugs only — no neon rings on the wood floor */}
      <div aria-hidden="true" className="absolute bottom-[4%] left-[-5%] h-[13%] w-[30%] rounded-[50%] opacity-55"
        style={{ background: "radial-gradient(ellipse at center, #a4133c 0%, #70102e 68%, transparent 100%)" }} />
      <div aria-hidden="true" className="absolute bottom-[3%] right-[-4%] h-[14%] w-[32%] rounded-[50%] opacity-55"
        style={{ background: "radial-gradient(ellipse at center, #a4133c 0%, #70102e 68%, transparent 100%)" }} />
      {/* warm pool of light around the mic, no ring outline */}
      <div aria-hidden="true" className="absolute left-1/2 top-[80%] h-[22%] w-[52%] -translate-x-1/2 -translate-y-1/2 rounded-[50%]"
        style={{ background: "radial-gradient(ellipse at center, rgba(255,186,92,0.34) 0%, rgba(255,150,60,0.12) 55%, transparent 100%)" }} />

      {/* furniture */}
      <Armchair className="absolute bottom-[31%] left-[1%] z-[4] w-[13%] max-w-[150px]"
        style={{ filter: "drop-shadow(0 8px 8px rgba(30,8,4,0.45))" }} />
      <Plant className="absolute bottom-[30%] left-[10.5%] z-[4] w-[7%] max-w-[92px]" />
      <Speaker className="absolute bottom-[31%] left-[16%] z-[4] w-[6.5%] max-w-[76px]"
        style={{ filter: "drop-shadow(0 8px 8px rgba(30,8,4,0.45))" }} />
      <Speaker className="absolute bottom-[31%] right-[12.5%] z-[4] w-[6.5%] max-w-[76px]"
        style={{ filter: "drop-shadow(0 8px 8px rgba(30,8,4,0.45))" }} />
      <Sofa className="absolute bottom-[29%] right-[-1%] z-[4] w-[19%] max-w-[220px]"
        style={{ filter: "drop-shadow(0 8px 8px rgba(30,8,4,0.45))" }} />
      <CoffeeTable className="absolute bottom-[12%] right-[5%] z-[5] w-[13%] max-w-[155px]" />

      {/* characters on the floor */}
      {stagePlayers.map((p, i) => {
        const seat = seatPos(i, stagePlayers.length);
        const isPerformer = p.id === data.performerId && data.phase === "perform";
        let pos = seat;
        let walking = false;
        let scale = 0.96;
        if (isPerformer) {
          if (data.turnStage === "walk-in") {
            const t = easeInOut(progress);
            pos = { x: lerp(seat.x, MIC_POS.x, t), y: lerp(seat.y, MIC_POS.y, t) };
            walking = progress < 0.98;
            scale = lerp(scale, 1.14, t);
          } else if (data.turnStage === "walk-back") {
            const t = easeInOut(progress);
            pos = { x: lerp(MIC_POS.x, seat.x, t), y: lerp(MIC_POS.y, seat.y, t) };
            walking = progress < 0.98;
            scale = lerp(1.14, scale, t);
          } else {
            pos = MIC_POS;
            scale = 1.14;
          }
        }
        const turnAt = data.turnOrder.indexOf(p.id);
        const done = data.phase !== "listen" && data.phase !== "lobby" && turnAt >= 0
          && (p.submitted || (data.phase === "perform" && turnAt < data.turnIndex));
        const isWinner = data.winners.includes(p.id)
          && (data.phase === "results" || data.phase === "finished");
        const speaking = isPerformer && (recording || replaySpeaking);
        const reacting = !isPerformer && data.phase === "perform" && p.present
          && (recording || revealing || data.turnStage === "walk-back");
        const listening = !isPerformer && p.present
          && (data.phase === "listen" || recording || playbackActive);
        const revealExpr: Expression | null = isPerformer && revealing
          ? revealScore === null ? "think"
            : revealScore >= 85 ? "winner"
            : revealScore >= 65 ? "laugh"
            : revealScore >= 45 ? "idle"
            : revealScore >= 25 ? "think" : "sleep"
          : null;
        const bow = isPerformer && data.turnStage === "walk-back" && progress < 0.3
          ? Math.sin((progress / 0.3) * Math.PI) : 0;
        const charSize = stagePlayers.length >= 7 ? 46 : stagePlayers.length >= 5 ? 54 : 60;
        const tilt = walking ? (MIC_POS.x >= seat.x ? 1 : -1)
          * (data.turnStage === "walk-back" ? -5 : 5) : 0;
        return (
          <div key={p.id} className="absolute flex flex-col items-center"
            style={{
              left: `${pos.x}%`, top: `${pos.y}%`,
              transform: `translate(-50%, -100%) scale(${scale}) rotate(${tilt + bow * 7}deg) scaleY(${1 - bow * 0.07})`,
              transition: "left 135ms linear, top 135ms linear, transform 260ms ease",
              zIndex: isPerformer ? 15 : 10 + Math.round(pos.y / 10),
            }}>
            {isPerformer && (
              <span aria-hidden="true" className="mb-0.5 block text-center text-[13px] leading-none text-[#ffd23f]"
                style={{ textShadow: "0 2px 4px rgba(0,0,0,0.75)" }}>▼</span>
            )}
            {reacting && recording && (
              <span aria-hidden="true" className="pointer-events-none absolute -top-3 right-0 z-20 text-base"
                style={{ animation: `float-note 1.6s ease-out ${i * 0.3}s infinite` }}>
                {i % 2 ? "♪" : "♥"}
              </span>
            )}
            <div className="stage-char-scale">
            <div className={walking ? "anim-walk-bob" : speaking ? "anim-speak-bounce"
                : isPerformer && revealing && revealScore !== null && revealScore >= 65 ? "anim-react"
                : reacting ? "anim-react" : "anim-bob"}
              style={{ animationDelay: `${i * 0.28}s` }}>
              <Character color={p.color} size={charSize} reacting={reacting} seed={p.id}
                motion={walking ? "walking" : speaking ? "speaking"
                  : reacting ? "reacting" : listening ? "listening"
                  : p.present ? "idle" : "still"}
                headTilt={listening && !reacting ? (seat.x < 49 ? 3.5 : seat.x > 51 ? -3.5 : 0) : 0}
                expression={isWinner ? "winner" : speaking ? "sing"
                  : revealExpr ?? (isPerformer && analyzing ? "think"
                  : data.phase === "scoring" ? "think"
                  : data.phase === "lobby" && p.ready ? "laugh"
                  : p.present ? "idle" : "sleep")}
                crown={isWinner || (isPerformer && revealing && revealScore !== null && revealScore >= 85)}
                walking={walking} speaking={speaking}
                mouthOpen={speaking ? Math.max(0.06, Math.min(1, voiceLevel)) : undefined}
                flip={walking && ((data.turnStage === "walk-in" && seat.x > MIC_POS.x)
                  || (data.turnStage === "walk-back" && seat.x < MIC_POS.x))} />
            </div>
            </div>
            {!isPerformer && (done || p.id === nextId || (data.phase === "lobby" && p.ready) || !p.present) && (
              <span aria-hidden="true" className="mt-0.5 whitespace-nowrap rounded-full bg-black/50 px-1.5 py-0.5 text-[10px] font-black leading-tight text-white">
                {!p.present ? "💤" : p.id === nextId && data.phase === "perform" ? "▶ next" : "✓"}
              </span>
            )}
          </div>
        );
      })}

      <MicStand active={recording || analyzing || revealing || playbackActive}
        level={recording || playbackActive ? voiceLevel || playbackLevel
          : analyzing ? 0.35 + 0.2 * Math.sin(serverNow / 160) : 0.5} />

      {/* HUD: round box · score cards · room controls */}
      <div className="absolute inset-x-0 top-0 z-40 flex flex-wrap items-start gap-1.5 px-2 min-[640px]:flex-nowrap sm:gap-2 sm:px-3"
        style={{ paddingTop: "max(0.5rem, env(safe-area-inset-top))" }}>
        <div className="shrink-0 rounded-xl bg-black/50 px-2.5 py-1.5 backdrop-blur-sm sm:px-3.5 sm:py-2"
          aria-label={data.phase === "lobby" ? "Lobby, ready check"
            : data.phase === "finished" ? "Final results"
            : `Round ${data.round} of ${data.totalRounds}, ${phaseLabel(data).toLowerCase()}`}>
          <p className="hud-round-title font-display text-sm font-extrabold leading-none tracking-wide text-[#ffb3a0] sm:text-xl">
            {data.phase === "lobby" ? "LOBBY"
              : data.phase === "finished" ? "FINALE"
              : `ROUND ${data.round} / ${data.totalRounds}`}
          </p>
          <p className="mt-1 text-[9px] font-black leading-none tracking-[0.18em] text-white/60 sm:text-[11px]">
            {phaseLabel(data)}
            {data.phase !== "lobby" && data.phase !== "finished" ? ` · ×${data.multiplier}` : ""}
          </p>
        </div>

        <div className="hud-cards order-3 flex w-full min-w-0 items-start justify-center gap-1 pt-0.5 min-[640px]:order-none min-[640px]:w-auto min-[640px]:flex-1 sm:gap-1.5"
          aria-label="Player scores">
          {data.players.map((p, i) => {
            const isPerformer = p.id === data.performerId && data.phase === "perform";
            const cardColor = PLAYER_COLORS[p.color % PLAYER_COLORS.length];
            return (
              <div key={p.id} className="score-card overflow-hidden rounded-lg bg-white text-center"
                style={{
                  flex: "1 1 0", maxWidth: 80, minWidth: 0,
                  transform: `rotate(${i % 2 ? 2.2 : -2.2}deg)${isPerformer ? " translateY(5px) scale(1.12)" : ""}`,
                  boxShadow: isPerformer
                    ? "0 0 0 3px #ffd23f, 0 8px 16px rgba(0,0,0,0.45)"
                    : "0 5px 12px rgba(0,0,0,0.4)",
                  opacity: p.present || p.isBot ? 1 : 0.55,
                  zIndex: isPerformer ? 2 : 1,
                }}
                aria-label={`${p.name}${p.id === data.meId ? " (you)" : ""}: ${
                  data.phase === "lobby" ? (p.ready ? "ready" : "not ready") : `${p.score} points`}`}>
                <div className="hud-avatar relative flex h-7 items-start justify-center overflow-hidden sm:h-9"
                  style={{ background: `linear-gradient(150deg, ${cardColor}, #ffd23f 130%)` }}>
                  <Character color={p.color} size={36} motion="still"
                    expression={data.phase === "lobby" && p.ready ? "laugh" : "idle"}
                    crown={data.hostPlayerId === p.id} />
                  {isPerformer && (
                    <span aria-hidden="true"
                      className="anim-pulse-ring absolute right-1 top-1 h-2.5 w-2.5 rounded-full bg-[#ff5d73] ring-2 ring-white" />
                  )}
                </div>
                <p className="hud-name truncate px-0.5 pt-0.5 text-[9px] font-black uppercase leading-tight text-[#2a1a2e] sm:text-[11px]">
                  {p.id === data.meId ? "You" : p.name.replace(/ \(bot\)$/, "")}
                </p>
                <p className={`hud-score font-display pb-1 font-extrabold leading-none ${
                  data.phase === "lobby"
                    ? p.ready ? "text-[10px] text-[#0a9d6c] sm:text-xs" : "text-[10px] text-[#c2435e] sm:text-xs"
                    : "text-base text-[#f59e0b] sm:text-[22px]"}`}>
                  {data.phase === "lobby" ? (p.ready ? "READY ✓" : "WAITING")
                    : <>{p.score}<span className="ml-0.5 align-middle text-[8px] font-black tracking-wide text-[#2a1a2e]/50">PTS</span></>}
                </p>
              </div>
            );
          })}
        </div>

        <div className="ml-auto flex shrink-0 flex-row items-center gap-1.5 min-[640px]:ml-0">
          <span className="rounded-full bg-black/50 px-2.5 py-1.5 font-display text-xs font-extrabold tracking-[0.2em] text-white backdrop-blur-sm"
            aria-label={`Room code ${data.code}`}>
            {data.code}
          </span>
          {!isFullscreen && (
            <button type="button" onClick={onToggleFullscreen}
              aria-label="Enter full screen"
              aria-pressed={false}
              className="rounded-full bg-black/55 px-3 py-2 text-xs font-extrabold text-white backdrop-blur-sm transition-colors hover:bg-black/75">
              ⛶ Full screen
            </button>
          )}
          <button type="button" onClick={onLeave} disabled={leaving}
            className="rounded-full bg-black/55 px-3 py-2 text-xs font-extrabold text-white/85 backdrop-blur-sm transition-colors hover:bg-black/75 disabled:opacity-50">
            Leave
          </button>
        </div>
      </div>

      <p className="rotate-hint absolute bottom-12 left-2 z-40 rounded-full bg-black/55 px-3 py-1.5 text-xs font-extrabold text-white backdrop-blur-sm">
        ↻ Rotate for the full stage
      </p>

      {/* bottom-centre: live waveform / big score / status pill */}
      {recording ? (
        <div className="absolute inset-x-0 bottom-2 z-30 flex flex-col items-center gap-1">
          <div className="flex h-8 items-center gap-1" aria-hidden="true">
            {Array.from({ length: 17 }, (_, i) => {
              const h = 4 + voiceLevel * 26 * (0.45 + 0.55 * Math.abs(Math.sin(i * 1.35 + serverNow / 90)));
              return <span key={i} className="w-1.5 rounded-full bg-[#ffd23f]"
                style={{ height: h, transition: "height 90ms linear" }} />;
            })}
          </div>
          <p className="flex items-center gap-2 rounded-full bg-black/60 px-3 py-1 font-display text-sm font-extrabold text-white">
            <span className="anim-pulse-ring inline-block h-3 w-3 rounded-full bg-[#ff5d73]" />
            {performer?.name} · {Math.max(0, Math.ceil(((data.phaseEndsAt ?? serverNow) - serverNow) / 1000))}s
          </p>
          <div className="h-1.5 w-48 overflow-hidden rounded-full bg-black/50" aria-hidden="true">
            <div className="h-full rounded-full bg-[#ff5d73]"
              style={{ width: `${Math.round(progress * 100)}%`, transition: "width 140ms linear" }} />
          </div>
        </div>
      ) : bigScore !== null ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-1 z-30 text-center" aria-live="polite">
          <p className="font-display text-sm font-extrabold uppercase tracking-[0.14em] text-white sm:text-base"
            style={{ textShadow: "0 2px 5px rgba(0,0,0,0.8)" }}>
            {revealing ? bigScoreName : `🏆 Top score · ${bigScoreName}`}
          </p>
          <p className="big-score font-display font-extrabold leading-none"
            aria-label={`Score ${revealing ? revealScore : winnerScore} out of 100`}>
            {bigScore}<span className="big-score-slash"> / 100</span>
          </p>
        </div>
      ) : (
        <p className="absolute inset-x-0 bottom-2.5 z-30 text-center" aria-live="polite">
          <span className="rounded-full bg-black/60 px-4 py-1.5 font-display text-sm font-extrabold text-white backdrop-blur-sm sm:text-base">
            {data.phase === "lobby"
              ? `🎤 ${data.players.length}/8 in · ${readyCount} ready`
              : data.phase === "listen"
              ? "🎧 Listen to the original…"
              : data.phase === "scoring"
              ? "🎧 Final judging…"
              : data.phase === "finished"
              ? "🏆 Final results!"
              : performer
              ? data.turnStage === "walk-in"
                ? `🎤 ${performer.id === data.meId ? "Your turn!" : `${performer.name}'s turn!`}`
                : data.turnStage === "analyzing"
                ? `🎧 Judging ${performer.name}'s voice match…`
                : data.turnStage === "reveal"
                ? `🎧 ${performer.name}'s result…`
                : `👏 ${performer.name}!`
              : ""}
          </span>
        </p>
      )}
    </section>
  );
}

/** Home screen: the same full living-room stage (wide camera, five
 *  formation, small centre mic) so the game looks like the game
 *  before a room is even created. Setup docks in the panel beside /
 *  below it, exactly like the room shell. */
export function HomeStageScene({ isFullscreen, onToggleFullscreen,
  onCreate, onSolo, onJoin, busy, creating }: {
  isFullscreen: boolean; onToggleFullscreen: () => void;
  onCreate: () => void; onSolo: () => void; onJoin: () => void;
  busy: boolean; creating: boolean;
}) {
  const cast = [0, 1, 2, 3, 4];
  // Centre performer mouths along; the rest listen, breathe, blink.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 150);
    return () => clearInterval(id);
  }, []);
  const mouth = 0.3 + 0.38 * Math.abs(Math.sin(tick * 0.9) * Math.sin(tick * 0.37 + 1));
  return (
    <section aria-label="Mimic Party living-room stage"
      className="relative h-full w-full overflow-hidden"
      style={{
        background: "radial-gradient(900px 420px at 50% 18%, rgba(255,176,92,0.30), transparent 62%), linear-gradient(to bottom, #3d1a24 0%, #572631 30%, #63323a 51%, #5a3418 51.4%, #3d220e 100%)",
      }}>
      <div aria-hidden="true" className="absolute inset-x-0 top-0 h-[52%] opacity-35"
        style={{ background: "repeating-linear-gradient(90deg, transparent 0 72px, rgba(0,0,0,0.28) 72px 76px)" }} />
      <div aria-hidden="true" className="absolute inset-x-0 top-[51%] h-[3px] bg-[#2e1a10] opacity-70" />
      {[16, 50, 84].map((x) => (
        <div key={x} aria-hidden="true" className="absolute top-0 flex flex-col items-center"
          style={{ left: `${x}%`, transform: "translateX(-50%)" }}>
          <div className="h-9 w-[2px] bg-[#2e1a10]" />
          <div className="h-3.5 w-3.5 rounded-full bg-[#ffe9a3]"
            style={{ boxShadow: "0 0 18px 7px rgba(255,214,110,0.55)" }} />
        </div>
      ))}
      <div aria-hidden="true" className="absolute left-[1%] top-[15%] w-[17%] max-w-[190px]">
        <div className="flex items-end gap-1 px-1">
          <Plant className="w-[42%]" />
          <Plant className="w-[30%] opacity-90" />
        </div>
        <div className="h-[5px] rounded bg-[#8a6a4a] shadow-[0_3px_6px_rgba(0,0,0,0.4)]" />
        <svg viewBox="0 0 120 44" className="w-full" aria-hidden="true">
          <path d="M2 2 q30 26 58 18 q30 -8 58 14" fill="none" stroke="#3a2410" strokeWidth="2" />
          {[10, 30, 52, 74, 96, 112].map((x, i) => (
            <circle key={x} cx={x} cy={[14, 22, 22, 16, 22, 30][i]} r="3.6" fill="#ffd76e"
              style={{ filter: "drop-shadow(0 0 5px rgba(255,205,80,0.95))" }} />
          ))}
        </svg>
      </div>
      <p aria-hidden="true" className="neon-sign absolute left-[2.5%] top-[27%] z-[2] -rotate-6 font-display font-extrabold leading-[1.02]">
        GOOD<br />VIBES<br />ONLY
      </p>
      <p aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-[16%] z-[1] text-center font-display font-extrabold leading-none"
        style={{ fontSize: "clamp(26px, 5vw, 52px)", textShadow: "0 3px 0 rgba(0,0,0,0.45), 0 0 26px rgba(255,150,60,0.35)" }}>
        <span className="text-[#ffb52e]">MIMIC</span>{" "}
        <span className="text-[#ff4d7e]">PARTY</span>
      </p>
      <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[49%]"
        style={{
          backgroundImage:
            "linear-gradient(to bottom, rgba(255,196,110,0.30), rgba(70,32,6,0.42) 78%)," +
            "repeating-linear-gradient(90deg, #a86428 0 68px, #7c451a 68px 71px, #b26e2e 71px 139px, #7c451a 139px 142px)",
        }} />
      <svg aria-hidden="true" viewBox="0 0 100 46" preserveAspectRatio="none"
        className="absolute inset-x-0 bottom-0 h-[49%] w-full">
        {[-30, -8, 12, 30, 44, 56, 70, 88, 108, 130].map((x) => (
          <line key={x} x1={50 + (x - 50) * 0.32} y1="0" x2={x} y2="46"
            stroke="rgba(66,32,8,0.55)" strokeWidth="0.55" />
        ))}
        {[9, 20, 33].map((y) => (
          <line key={y} x1="0" y1={y} x2="100" y2={y} stroke="rgba(66,32,8,0.35)" strokeWidth="0.45" />
        ))}
      </svg>
      <div aria-hidden="true" className="absolute bottom-[4%] left-[-5%] h-[13%] w-[30%] rounded-[50%] opacity-55"
        style={{ background: "radial-gradient(ellipse at center, #a4133c 0%, #70102e 68%, transparent 100%)" }} />
      <div aria-hidden="true" className="absolute bottom-[3%] right-[-4%] h-[14%] w-[32%] rounded-[50%] opacity-55"
        style={{ background: "radial-gradient(ellipse at center, #a4133c 0%, #70102e 68%, transparent 100%)" }} />
      <div aria-hidden="true" className="absolute left-1/2 top-[80%] h-[22%] w-[52%] -translate-x-1/2 -translate-y-1/2 rounded-[50%]"
        style={{ background: "radial-gradient(ellipse at center, rgba(255,186,92,0.34) 0%, rgba(255,150,60,0.12) 55%, transparent 100%)" }} />
      <Armchair className="absolute bottom-[31%] left-[1%] z-[4] w-[13%] max-w-[150px]"
        style={{ filter: "drop-shadow(0 8px 8px rgba(30,8,4,0.45))" }} />
      <Plant className="absolute bottom-[30%] left-[10.5%] z-[4] w-[7%] max-w-[92px]" />
      <Speaker className="absolute bottom-[31%] left-[16%] z-[4] w-[6.5%] max-w-[76px]"
        style={{ filter: "drop-shadow(0 8px 8px rgba(30,8,4,0.45))" }} />
      <Speaker className="absolute bottom-[31%] right-[12.5%] z-[4] w-[6.5%] max-w-[76px]"
        style={{ filter: "drop-shadow(0 8px 8px rgba(30,8,4,0.45))" }} />
      <Sofa className="absolute bottom-[29%] right-[-1%] z-[4] w-[19%] max-w-[220px]"
        style={{ filter: "drop-shadow(0 8px 8px rgba(30,8,4,0.45))" }} />
      <CoffeeTable className="absolute bottom-[12%] right-[5%] z-[5] w-[13%] max-w-[155px]" />
      {cast.map((c, i) => {
        const seat = seatPos(i, 5);
        return (
          <div key={c} className="home-cast absolute flex flex-col items-center" aria-hidden="true"
            style={{
              left: `${seat.x}%`, top: `${seat.y}%`,
              transform: "translate(-50%, -100%)",
              zIndex: 10,
            }}>
            <div className="stage-char-scale"><div className={i === 2 ? "anim-speak-bounce" : undefined}>
              <Character color={c} size={54} seed={i + 1}
                motion={i === 2 ? "speaking" : "listening"}
                headTilt={i < 2 ? 3.5 : i > 2 ? -3.5 : 0}
                expression={i === 2 ? "sing" : i % 2 ? "laugh" : "idle"}
                speaking={i === 2} mouthOpen={i === 2 ? mouth : undefined} />
            </div></div>
          </div>
        );
      })}
      <div className="home-mic pointer-events-none absolute inset-0" aria-hidden="true">
        <MicStand active level={0.5} />
      </div>
      {!isFullscreen && (
        <button type="button" onClick={onToggleFullscreen}
          aria-label="Enter full screen" aria-pressed={false}
          className="absolute right-3 top-3 z-40 rounded-full bg-black/55 px-3 py-2 text-xs font-extrabold text-white backdrop-blur-sm transition-colors hover:bg-black/75"
          style={{ marginTop: "env(safe-area-inset-top)" }}>
          ⛶ Full screen
        </button>
      )}
      <div className="home-play absolute inset-x-0 bottom-0 z-40 flex flex-wrap items-center justify-center gap-2 px-3">
        <button type="button" onClick={onCreate} disabled={busy}
          className="btn-party bg-[var(--coral)] px-7 py-3.5 text-xl text-white shadow-[0_8px_22px_rgba(0,0,0,0.5)]">
          {creating ? "Setting the stage…" : "▶ Create a party room"}
        </button>
        <button type="button" onClick={onJoin} disabled={busy}
          className="btn-party bg-white/92 px-5 py-3 text-base text-[#2a1a2e] shadow-[0_8px_22px_rgba(0,0,0,0.45)]">
          Join with code
        </button>
        <button type="button" onClick={onSolo} disabled={busy}
          className="btn-party bg-[var(--sky)] px-5 py-3 text-base text-[#06283a] shadow-[0_8px_22px_rgba(0,0,0,0.45)]">
          Solo test with 3 bots
        </button>
      </div>
    </section>
  );
}
