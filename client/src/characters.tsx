/* Full-body layered cartoon performers with soft 3D-toy shading
 * (gradient skin/outfits, gloss highlights, contact shadow), one
 * original comedy personality + outfit per player colour. Identity =
 * colour, preserved across rooms/rounds. Walking swings arms+legs;
 * speaking gestures with a voice-synced mouth; reacting claps/laughs;
 * idle uses each character's signature funny pose. */

export const PLAYER_COLORS = ["#ff5d73", "#ffd23f", "#3fe0b0", "#4cc9f0", "#b388ff", "#ff9f43", "#ff7ac6", "#7ee081"];

export type Expression = "idle" | "sing" | "laugh" | "sleep" | "winner" | "think";
/** Body-language state: breathing/blinking/head offsets per state. */
export type CharacterMotion = "idle" | "listening" | "speaking" | "reacting" | "walking" | "still";

const SKIN = ["#ffd9b3", "#e8a06a", "#ffcf9e", "#f2c094", "#ffe0c7", "#d98e5f", "#ffd9b3", "#b97a4e"];
const OUTFIT = ["#3a86ff", "#7b2ff7", "#37b24d", "#ff8fab", "#5a189a", "#12b5a5", "#ffcf3f", "#2b2d42"];
const OUTFIT2 = ["#ffd23f", "#ffd23f", "#2b9348", "#ffd6a5", "#ff5d8f", "#ff7ac6", "#ff5d73", "#3fe0b0"];
const PANTS = ["#3a86ff", "#5a189a", "#8a5a2b", "#4361ee", "#3c096c", "#12b5a5", "#ff5d73", "#343a40"];
const SHOES = ["#ff5d73", "#ffd23f", "#e9ecef", "#ffffff", "#17102e", "#ffffff", "#4cc9f0", "#ff9f43"];
const HAIR = ["#37d67a", "#3b2314", "#e8590c", "#6f4e37", "#ff5d8f", "#5c3d2e", "#ff5d73", "#17102e"];
/** [scaleX, scaleY] silhouette per character — tall, round, tiny… */
const BUILD: [number, number][] = Array.from({ length: 8 }, () => [1, 1] as [number, number]); // standardized proportions for every performer
/** Idle arm poses: [left path, left hand, right path, right hand]. */
const IDLE_ARMS: [string, [number, number], string, [number, number]][] = [
  ["M36 92 q-16 2 -20 -12", [16, 78], "M84 92 q18 -4 24 -16", [108, 74]], // finger guns up
  ["M36 92 q-14 10 -10 26", [26, 118], "M84 92 q14 -14 12 -30", [97, 60]], // crooner point-up
  ["M36 92 q-10 14 2 24", [40, 117], "M84 92 q10 14 -2 24", [80, 117]], // nervous fists
  ["M36 92 q-12 12 -8 28", [28, 121], "M84 92 q12 12 8 28", [92, 121]], // stiff worried
  ["M36 92 q-16 -8 -14 -26", [23, 64], "M84 92 q18 -6 24 -20", [108, 70]], // diva drama
  ["M36 92 q-16 4 -18 -10", [18, 80], "M84 92 q16 4 18 -10", [102, 80]], // double thumbs-up
  ["M36 92 q-18 -2 -24 -16", [12, 74], "M84 92 q18 -2 24 -16", [108, 74]], // ta-da!
  ["M36 92 q-14 8 -12 24", [24, 117], "M84 92 q14 -10 10 -26", [95, 64]], // DJ one-hand-up
];
/** Idle foot stance offsets [leftX, rightX]. */
const STANCE: [number, number][] = Array.from({ length: 8 }, () => [44, 78] as [number, number]);

export function Character({ color, expression = "idle", size = 72, crown = false,
  mouthOpen, walking = false, speaking = false, reacting = false, flip = false,
  motion, seed, headTilt = 0 }: {
  color: number; expression?: Expression; size?: number; crown?: boolean;
  /** 0–1 live mouth opening, synced to the performer's voice level. */
  mouthOpen?: number;
  walking?: boolean;
  speaking?: boolean;
  /** Audience reaction: clapping arms + laughing face. */
  reacting?: boolean;
  flip?: boolean;
  /** Idle/listening/speaking body language; derived from flags if omitted. */
  motion?: CharacterMotion;
  /** Desyncs breathing/blink/head-sway between characters. */
  seed?: number;
  /** Base head lean in degrees (e.g. listening toward the mic). */
  headTilt?: number;
}) {
  const c = ((color % 8) + 8) % 8;
  const skin = SKIN[c] ?? "#ffd9b3";
  const outfit = OUTFIT[c] ?? "#3a86ff";
  const outfit2 = OUTFIT2[c] ?? "#ffd23f";
  const pants = PANTS[c] ?? "#3a86ff";
  const shoes = SHOES[c] ?? "#ff5d73";
  const hair = HAIR[c] ?? "#3b2314";
  const [sx, sy] = BUILD[c] ?? [1, 1];
  const [footL, footR] = STANCE[c] ?? [44, 78];
  const ink = "#241447";
  const expr: Expression = reacting ? "laugh" : expression;
  const gesturing = speaking || reacting;
  const state: CharacterMotion = motion
    ?? (walking ? "walking" : speaking ? "speaking" : reacting ? "reacting" : "idle");
  const phase = seed ?? c;
  // Negative delays start each loop mid-cycle, so the cast never
  // breathes, blinks or sways in unison.
  const breatheDelay = `${-((phase * 0.83) % 3.4).toFixed(2)}s`;
  const blinkDelay = `${-((phase * 1.37 + c * 0.61) % 4.6).toFixed(2)}s`;
  const headDelay = `${-((phase * 0.57) % 3.1).toFixed(2)}s`;
  const level = Math.max(0, Math.min(1, mouthOpen ?? 0));
  const headClass = state === "still" || state === "walking" ? undefined
    : state === "listening" ? "char-head-listen"
    : state === "speaking" ? "char-head-speak"
    : state === "reacting" ? "char-head-react" : "char-head-idle";
  const breatheClass = state === "still" || state === "walking" ? undefined
    : state === "listening" ? "char-breathe-listen" : "char-breathe";

  const pupilDx = expr === "think" ? 3 : speaking ? 0 : c % 2 ? -1.5 : 1.5;
  const eyes = expr === "laugh" || expr === "winner"
    ? (<><path d="M38 54 q7 -8 14 0" stroke={ink} strokeWidth="4" fill="none" strokeLinecap="round" />
       <path d="M68 54 q7 -8 14 0" stroke={ink} strokeWidth="4" fill="none" strokeLinecap="round" /></>)
    : expr === "sleep"
    ? (<><path d="M38 55 q7 4 14 0" stroke={ink} strokeWidth="4" fill="none" strokeLinecap="round" />
       <path d="M68 55 q7 4 14 0" stroke={ink} strokeWidth="4" fill="none" strokeLinecap="round" /></>)
    : (<>
        <ellipse cx="45" cy="52" rx="10" ry="12" fill="#fff" stroke={ink} strokeWidth="2.6" />
        <ellipse cx="75" cy="52" rx="10" ry="12" fill="#fff" stroke={ink} strokeWidth="2.6" />
        <circle cx={45 + pupilDx} cy={speaking ? 50 : 54} r="4.6" fill={ink} />
        <circle cx={75 + pupilDx} cy={speaking ? 50 : 54} r="4.6" fill={ink} />
        <circle cx={46.6 + pupilDx} cy={48.4} r="1.7" fill="#fff" />
        <circle cx={76.6 + pupilDx} cy={48.4} r="1.7" fill="#fff" />
        {c === 4 && (<>
          <path d="M34 44 l-6 -4 M86 44 l6 -4" stroke={ink} strokeWidth="3" strokeLinecap="round" />
          <path d="M36 42 q9 -6 18 -2 M66 40 q9 -4 18 2" stroke="#ff5d8f" strokeWidth="4.5" fill="none" strokeLinecap="round" />
        </>)}
      </>);
  const brows = expr === "sleep" || c === 4 ? null
    : expr === "think" || c === 3
    ? <path d="M36 38 q9 -7 18 -3 M66 35 q9 -4 18 3" stroke={ink} strokeWidth="3.4" fill="none" strokeLinecap="round" />
    : speaking || expr === "sing"
    ? <path d="M36 37 q9 -6 18 -2 M66 35 q9 -4 18 2" stroke={ink} strokeWidth="3.4" fill="none" strokeLinecap="round" />
    : <path d="M37 39 q8 -4 16 -1 M67 38 q8 -3 16 1" stroke={ink} strokeWidth="3.2" fill="none" strokeLinecap="round" />;

  const grin = (
    <path d="M42 68 q18 16 36 0 q-2 15 -18 15 q-16 0 -18 -15" fill="#7a1f2b" stroke={ink} strokeWidth="2.6" />
  );
  const teeth = (
    <path d="M44 69 q16 10 32 0 l-2 8 q-14 6 -28 0 Z" fill="#fff" stroke={ink} strokeWidth="2.4" />
  );
  const mouth = mouthOpen !== undefined
    ? (<>
        <ellipse cx="60" cy={71 + mouthOpen * 2.2} rx={5.5 + mouthOpen * 6.5} ry={1.6 + mouthOpen * 11.5}
          style={{ transition: "all 75ms ease-out" }}
          fill="#7a1f2b" stroke={ink} strokeWidth="2.6" />
        {mouthOpen > 0.22 && <path d={`M${52 - mouthOpen * 2} ${66.5 + mouthOpen} q8 ${3 + mouthOpen * 2} 16 0 l-1.5 4.5 q-6.5 2.5 -13 0 Z`}
          style={{ transition: "all 75ms ease-out" }} fill="#fff" opacity="0.95" />}
        {mouthOpen > 0.3 && <ellipse cx="60" cy={76 + mouthOpen * 5} rx={3.6 + mouthOpen * 3.4}
          ry={1.8 + mouthOpen * 3.2} style={{ transition: "all 75ms ease-out" }} fill="#ff8fa3" />}
      </>)
    : expr === "sing" ? (<>
        <ellipse cx="60" cy="72" rx="10" ry="12" fill="#7a1f2b" stroke={ink} strokeWidth="2.6" />
        <ellipse cx="60" cy="79" rx="6" ry="4" fill="#ff8fa3" />
      </>)
    : expr === "laugh" || expr === "winner" ? <>{grin}{teeth}</>
    : expr === "sleep" ? <circle cx="60" cy="71" r="4.5" fill="#7a1f2b" stroke={ink} strokeWidth="2.2" />
    : expr === "think" ? <path d="M50 73 q10 -5 20 0" stroke={ink} strokeWidth="3.6" fill="none" strokeLinecap="round" />
    : c === 0 ? (<>{grin}<path d="M54 80 q6 12 13 4 q1 -7 -6 -8 q-7 0 -7 4" fill="#ff8fa3" stroke={ink} strokeWidth="2.2" /></>)
    : c === 1 || c === 5 ? teeth
    : c === 2 ? (<>
        <rect x="45" y="67" width="30" height="11" rx="5" fill="#fff" stroke={ink} strokeWidth="2.6" />
        <path d="M52 67 v11 M60 67 v11 M68 67 v11 M45 72.5 h30" stroke={ink} strokeWidth="1.8" />
      </>)
    : c === 3 ? <ellipse cx="60" cy="72" rx="6" ry="7.5" fill="#7a1f2b" stroke={ink} strokeWidth="2.4" />
    : c === 4 ? (<>
        <path d="M46 67 q14 12 28 0 q-1 13 -14 13 q-13 0 -14 -13" fill="#c9184a" stroke={ink} strokeWidth="2.6" />
        <path d="M49 68 q11 7 22 0 l-1 6 q-10 4 -20 0 Z" fill="#fff" />
      </>)
    : c === 6 ? <>{grin}{teeth}</>
    : <path d="M48 69 q12 9 24 0" stroke={ink} strokeWidth="3.8" fill="none" strokeLinecap="round" />;

  const armClass = (side: "a" | "b") => walking
    ? `arm-swing-${side}` : gesturing ? `arm-gesture-${side}` : undefined;
  const idleArms = IDLE_ARMS[c] ?? IDLE_ARMS[0]!;
  const arms = walking || gesturing ? (<>
      <path className={armClass("a")} d="M36 92 q-14 10 -12 28" stroke={`url(#outfitGrad-${c})`} strokeWidth="13"
        fill="none" strokeLinecap="round" />
      <path className={armClass("b")} d="M84 92 q14 10 12 28" stroke={`url(#outfitGrad-${c})`} strokeWidth="13"
        fill="none" strokeLinecap="round" />
      <circle className={armClass("a")} cx="24" cy="122" r="8" fill={`url(#skinGrad-${c})`} stroke={ink} strokeWidth="2.4" />
      <circle className={armClass("b")} cx="96" cy="122" r="8" fill={`url(#skinGrad-${c})`} stroke={ink} strokeWidth="2.4" />
    </>) : (<>
      <path d={idleArms[0]} stroke={`url(#outfitGrad-${c})`} strokeWidth="13" fill="none" strokeLinecap="round" />
      <path d={idleArms[2]} stroke={`url(#outfitGrad-${c})`} strokeWidth="13" fill="none" strokeLinecap="round" />
      <circle cx={idleArms[1][0]} cy={idleArms[1][1]} r="8.5" fill={`url(#skinGrad-${c})`} stroke={ink} strokeWidth="2.4" />
      <circle cx={idleArms[3][0]} cy={idleArms[3][1]} r="8.5" fill={`url(#skinGrad-${c})`} stroke={ink} strokeWidth="2.4" />
      {c === 5 && (<>
        <path d="M18 80 v-11 M102 80 v-11" stroke={skin} strokeWidth="6" strokeLinecap="round" />
      </>)}
      {c === 1 && <path d="M97 60 v-12" stroke={skin} strokeWidth="6" strokeLinecap="round" />}
    </>);

  const leg = (side: "a" | "b", hipX: number, footX: number) => (
    <g className={walking ? `leg-swing-${side}` : undefined}>
      <path d={`M${hipX} 124 q${(footX - hipX) / 2} 16 ${footX - hipX} 30`}
        stroke={`url(#pantsGrad-${c})`} strokeWidth="14" fill="none" strokeLinecap="round" />
      <path d={`M${hipX - 3} 126 q${(footX - hipX) / 2} 15 ${footX - hipX} 28`}
        stroke="#ffffff" strokeWidth="3.6" fill="none" strokeLinecap="round" opacity="0.22" />
      {c === 3 ? (<>
        <ellipse cx={footX} cy="160" rx="11" ry="7" fill="#fff" stroke={ink} strokeWidth="2.4" />
        <path d={`M${footX - 6} 155 q-3 -12 2 -14 q4 4 3 13 M${footX + 5} 155 q0 -12 6 -13 q3 6 -1 13`}
          fill="#fff" stroke={ink} strokeWidth="2.2" />
        <circle cx={footX - 3} cy="159" r="1.6" fill={ink} />
        <circle cx={footX + 4} cy="159" r="1.6" fill={ink} />
      </>) : (<>
        <path d={`M${footX - 11} 162 q0 -9 10 -9 l9 0 q7 0 7 6 q0 4 -6 4 l-16 0 q-4 0 -4 -1`}
          fill={shoes} stroke={ink} strokeWidth="2.5" strokeLinejoin="round" />
        <path d={`M${footX - 11} 161 h26`} stroke="#fff" strokeWidth="3.4" strokeLinecap="round" />
      </>)}
    </g>
  );

  const torsoDetail = c === 0 ? (<>
      <path d="M44 84 h32 v10 h-32 Z" fill="#fff" opacity="0.9" />
      <path d="M44 84 h7 v34 h-7 Z M69 84 h7 v34 h-7 Z" fill={outfit} />
      <circle cx="47.5" cy="102" r="3.4" fill={outfit2} stroke={ink} strokeWidth="1.8" />
      <circle cx="72.5" cy="102" r="3.4" fill={outfit2} stroke={ink} strokeWidth="1.8" />
      <circle cx="54" cy="116" r="4" fill="#ff5d73" /><circle cx="68" cy="122" r="4" fill="#3fe0b0" />
      <circle cx="60" cy="108" r="3.4" fill="#ff7ac6" />
    </>)
    : c === 1 ? (<>
      <path d="M48 82 L60 104 L72 82 L66 80 L60 90 L54 80 Z" fill={outfit2} stroke={ink} strokeWidth="2" strokeLinejoin="round" />
      <path d="M52 96 q8 8 16 0" stroke={outfit2} strokeWidth="3.4" fill="none" />
      <circle cx="60" cy="103" r="4" fill={outfit2} stroke={ink} strokeWidth="1.8" />
      <path d="M40 126 h40" stroke={outfit2} strokeWidth="5" />
      {[[46, 112], [74, 116], [58, 120], [70, 98]].map(([x = 0, y = 0]) => (
        <path key={`${x}-${y}`} d={`M${x} ${y - 4} l1.6 3.4 L${x + 5} ${y} l-3.4 1.6 L${x} ${y + 5} l-1.6 -3.4 L${x - 5} ${y} l3.4 -1.6 Z`} fill="#fff" opacity="0.85" />
      ))}
    </>)
    : c === 2 ? (<>
      <path d="M60 84 v42" stroke={outfit2} strokeWidth="3.4" />
      <path d="M44 112 h32 l-4 14 h-24 Z" fill={outfit2} stroke={ink} strokeWidth="2.2" strokeLinejoin="round" />
      <path d="M50 84 q-2 10 2 16 M70 84 q2 10 -2 16" stroke="#fff" strokeWidth="3" fill="none" strokeLinecap="round" />
    </>)
    : c === 3 ? (<>
      <path d="M60 82 v44" stroke={ink} strokeWidth="2.6" />
      <path d="M42 82 h36 l-3 9 h-30 Z" fill="#fff" opacity="0.85" />
      <circle cx="48" cy="104" r="5" fill="#3fe0b0" stroke={ink} strokeWidth="1.8" />
      <rect x="66" y="98" width="11" height="11" rx="2" fill="#ffd23f" stroke={ink} strokeWidth="1.8" />
      <circle cx="50" cy="120" r="4" fill="#ff7ac6" stroke={ink} strokeWidth="1.8" />
    </>)
    : c === 4 ? (<>
      <path d="M46 84 q14 10 28 0 l-4 16 q-10 6 -20 0 Z" fill="#f8edff" />
      <path d="M44 118 h32 l6 14 h-44 Z" fill={outfit2} stroke={ink} strokeWidth="2.2" strokeLinejoin="round" />
      <path d="M60 100 l3 6 6 1 -4.5 4 1 6.5 L60 114 l-5.5 3.5 1 -6.5 L51 107 l6 -1 Z" fill="#ffd23f" stroke={ink} strokeWidth="1.8" strokeLinejoin="round" />
    </>)
    : c === 5 ? (<>
      <path d="M60 82 v44" stroke="#fff" strokeWidth="3.4" />
      <path d="M38 96 q22 8 44 0" stroke={outfit2} strokeWidth="6" fill="none" />
      <path d="M38 108 q22 8 44 0" stroke="#ffd23f" strokeWidth="6" fill="none" />
    </>)
    : c === 6 ? (<>
      <path d="M60 84 L44 76 q-4 12 4 16 Z M60 84 L76 76 q4 12 -4 16 Z" fill="#ff5d73" stroke={ink} strokeWidth="2.2" strokeLinejoin="round" />
      <circle cx="60" cy="84" r="5" fill="#4cc9f0" stroke={ink} strokeWidth="2" />
      <circle cx="52" cy="104" r="4.4" fill="#ff5d73" stroke={ink} strokeWidth="1.8" />
      <circle cx="68" cy="114" r="4.4" fill="#4cc9f0" stroke={ink} strokeWidth="1.8" />
      <circle cx="54" cy="122" r="3.6" fill="#3fe0b0" stroke={ink} strokeWidth="1.8" />
    </>)
    : (<>
      <path d="M44 112 h32 l-4 14 h-24 Z" fill="#1d1e33" stroke={outfit2} strokeWidth="2.2" strokeLinejoin="round" />
      <path d="M48 92 q12 10 24 0" stroke={outfit2} strokeWidth="3.4" fill="none" />
      <path d="M60 88 l2.4 5 5.6.8 -4 4 1 5.6 -5 -2.6 -5 2.6 1 -5.6 -4 -4 5.6 -.8 Z" fill={outfit2} />
    </>);

  const headgear = c === 0 ? (<>
      <path d="M34 40 q2 -22 26 -22 q24 0 26 22 l-8 2 q-18 -8 -36 0 Z" fill={hair} stroke={ink} strokeWidth="2.4" />
      <path d="M36 34 a24 15 0 0 1 48 0 Z" fill="#ffd23f" stroke={ink} strokeWidth="2.6" />
      <path d="M60 19 a24 15 0 0 1 24 15 l-24 0 Z" fill="#4cc9f0" />
      <path d="M82 32 q16 -2 20 4 q-14 5 -22 2 Z" fill="#ff5d73" stroke={ink} strokeWidth="2.4" strokeLinejoin="round" />
      <path d="M60 18 v-8" stroke={ink} strokeWidth="3" strokeLinecap="round" />
      <g className={walking || speaking ? "anim-propeller" : undefined} style={{ transformOrigin: "60px 9px" }}>
        <ellipse cx="44" cy="9" rx="16" ry="4" fill="#4cc9f0" stroke={ink} strokeWidth="2.2" />
        <ellipse cx="76" cy="9" rx="16" ry="4" fill="#ff7ac6" stroke={ink} strokeWidth="2.2" />
      </g>
      <circle cx="60" cy="9" r="4" fill="#ffd23f" stroke={ink} strokeWidth="2.2" />
      {[[40, 62], [46, 66], [76, 64], [82, 60]].map(([x = 0, y = 0]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="1.7" fill="#e8590c" opacity="0.8" />
      ))}
    </>)
    : c === 1 ? (<>
      <path d="M32 46 q-6 -30 22 -34 q26 -6 34 10 q6 14 -4 24 q2 -16 -12 -20 q-24 -6 -32 8 q-4 8 -8 12" fill={hair} stroke={ink} strokeWidth="2.6" strokeLinejoin="round" />
      <path d="M44 22 q14 -10 30 -4" stroke="#7a4a21" strokeWidth="5" fill="none" strokeLinecap="round" />
      <path d="M30 52 l7 -12 l4 9 l10 -4 l-3 11 l-14 2 Z M90 52 l-7 -12 l-4 9 l-10 -4 l3 11 l14 2 Z"
        fill="#ffd23f" stroke={ink} strokeWidth="2.4" strokeLinejoin="round" />
      <path d="M48 50 h24" stroke="#ffd23f" strokeWidth="4" />
    </>)
    : c === 2 ? (<>
      <path d="M28 62 q-6 -38 32 -42 q38 4 32 42 q-2 14 -12 18 l-4 -12 q-16 6 -32 0 l-4 12 q-10 -4 -12 -18"
        fill={outfit} stroke={ink} strokeWidth="2.8" strokeLinejoin="round" />
      <path d="M44 24 l6 -10 l5 9 M60 20 l6 -11 l5 10 M76 24 l6 -9 l4 10" fill="#ffd23f" stroke={ink} strokeWidth="2.2" strokeLinejoin="round" />
      <path d="M38 34 q6 -12 18 -10 q-4 6 -2 10 q8 -8 16 -4 q-10 2 -14 8 q-10 -6 -18 -4" fill={hair} />
      <path d="M60 2 L72 22 L48 22 Z" fill="#ff7ac6" stroke={ink} strokeWidth="2.4" strokeLinejoin="round" />
      <path d="M54 12 h12 M51 17 h18" stroke="#ffd23f" strokeWidth="3.4" />
      <circle cx="60" cy="3" r="4.4" fill="#ffd23f" stroke={ink} strokeWidth="2" />
      <circle cx="45" cy="52" r="13" fill="#ffffff22" stroke={ink} strokeWidth="3" />
      <circle cx="75" cy="52" r="13" fill="#ffffff22" stroke={ink} strokeWidth="3" />
      <path d="M58 52 h4" stroke={ink} strokeWidth="3" />
      {expr !== "laugh" && expr !== "winner" && expr !== "sleep" && (<>
        <path d="M45 52 m-6 0 a6 6 0 1 1 12 0 a6 6 0 1 1 -12 0 M45 52 m-3 0 a3 3 0 1 1 6 0 a3 3 0 1 1 -6 0" fill="none" stroke={ink} strokeWidth="1.6" />
        <path d="M75 52 m-6 0 a6 6 0 1 1 12 0 a6 6 0 1 1 -12 0 M75 52 m-3 0 a3 3 0 1 1 6 0 a3 3 0 1 1 -6 0" fill="none" stroke={ink} strokeWidth="1.6" />
      </>)}
    </>)
    : c === 3 ? (<>
      <path d="M30 58 q-4 -36 30 -38 q34 2 30 38 l-6 16 q-4 -4 -4 -14 l0 -14 q-20 -8 -40 0 l0 14 q0 10 -4 14 Z"
        fill="#b08968" stroke={ink} strokeWidth="2.8" strokeLinejoin="round" />
      <path d="M34 44 q26 -12 52 0" stroke="#7f5539" strokeWidth="6" fill="none" />
      <circle cx="44" cy="32" r="12" fill="#aee6ff" stroke={ink} strokeWidth="3" />
      <circle cx="76" cy="32" r="12" fill="#aee6ff" stroke={ink} strokeWidth="3" />
      <path d="M56 32 h8 M38 26 l8 10 M70 26 l8 10" stroke={ink} strokeWidth="2.6" />
      <path d="M40 62 q-2 12 4 18 M80 62 q2 12 -4 18" stroke={hair} strokeWidth="6" fill="none" strokeLinecap="round" />
    </>)
    : c === 4 ? (<>
      <path d="M36 40 q-26 -22 -34 6 q-4 20 10 26 q-8 -16 2 -24 q8 14 18 16 Z" fill={hair} stroke={ink} strokeWidth="2.6" strokeLinejoin="round" />
      <path d="M84 40 q26 -22 34 6 q4 20 -10 26 q8 -16 -2 -24 q-8 14 -18 16 Z" fill="#4cc9f0" stroke={ink} strokeWidth="2.6" strokeLinejoin="round" />
      <path d="M32 44 q4 -24 28 -24 q24 0 28 24 q-14 -12 -28 -12 q-14 0 -28 12" fill="#b388ff" stroke={ink} strokeWidth="2.6" strokeLinejoin="round" />
      <path d="M34 30 L20 18 q-6 12 4 18 Z M34 30 L48 18 q6 12 -4 18 Z" fill="#ff5d8f" stroke={ink} strokeWidth="2.4" strokeLinejoin="round" />
      <circle cx="34" cy="29" r="5.4" fill="#ffd23f" stroke={ink} strokeWidth="2.2" />
      <path d="M86 30 L72 18 q-6 12 4 18 Z M86 30 L100 18 q6 12 -4 18 Z" fill="#ff5d8f" stroke={ink} strokeWidth="2.4" strokeLinejoin="round" />
      <circle cx="86" cy="29" r="5.4" fill="#ffd23f" stroke={ink} strokeWidth="2.2" />
    </>)
    : c === 5 ? (<>
      <path d="M30 44 q-4 -26 30 -28 q34 2 30 28 q-6 -14 -30 -14 q-24 0 -30 14" fill={hair} stroke={ink} strokeWidth="2.6" strokeLinejoin="round" />
      <circle cx="36" cy="28" r="9" fill={hair} /><circle cx="54" cy="20" r="10" fill={hair} />
      <circle cx="72" cy="20" r="10" fill={hair} /><circle cx="86" cy="30" r="9" fill={hair} />
      <rect x="30" y="34" width="60" height="11" rx="5.5" fill="#fff7ea" stroke={ink} strokeWidth="2.6" />
      <path d="M34 39.5 h52" stroke="#ff7ac6" strokeWidth="3.4" />
      <rect x="28" y="48" width="64" height="17" rx="8" fill="#4cc9f0" stroke={ink} strokeWidth="2.8" />
      <path d="M34 62 L56 50 M56 62 L78 50" stroke="#ff7ac6" strokeWidth="5" strokeLinecap="round" />
      <path d="M38 70 q22 -12 44 0 q-4 12 -16 10 q-6 -1 -6 -6 q0 5 -6 6 q-12 2 -16 -10" fill={hair} stroke={ink} strokeWidth="2.4" strokeLinejoin="round" />
    </>)
    : c === 6 ? (<>
      <circle cx="34" cy="34" r="13" fill={hair} stroke={ink} strokeWidth="2.4" />
      <circle cx="52" cy="24" r="14" fill="#ffd23f" stroke={ink} strokeWidth="2.4" />
      <circle cx="70" cy="24" r="14" fill="#4cc9f0" stroke={ink} strokeWidth="2.4" />
      <circle cx="87" cy="35" r="13" fill="#3fe0b0" stroke={ink} strokeWidth="2.4" />
      <circle cx="60" cy="61" r="8" fill="#ff2e4d" stroke={ink} strokeWidth="2.6" />
      <circle cx="57" cy="58" r="2.4" fill="#ffb3c1" />
    </>)
    : (<>
      <path d="M34 42 q-2 -20 12 -26 l4 10 q4 -12 14 -14 l2 12 q10 -6 16 2 l-8 8 q12 2 12 14 q-26 -12 -52 -6"
        fill={hair} stroke={ink} strokeWidth="2.6" strokeLinejoin="round" />
      <path d="M38 30 L30 12 q12 0 16 10 Z M82 30 L90 12 q-12 0 -16 10 Z" fill={outfit} stroke={ink} strokeWidth="2.6" strokeLinejoin="round" />
      <path d="M38 27 L34 17 q6 1 8 6 Z M82 27 L86 17 q-6 1 -8 6 Z" fill="#ff8fab" />
      <path d="M28 52 a34 30 0 0 1 64 0" fill="none" stroke={ink} strokeWidth="6" />
      <rect x="20" y="48" width="14" height="24" rx="7" fill={outfit2} stroke={ink} strokeWidth="2.6" />
      <rect x="86" y="48" width="14" height="24" rx="7" fill={outfit2} stroke={ink} strokeWidth="2.6" />
    </>);

  return (
    <svg width={size} height={size * 1.43} viewBox="0 0 120 172" role="img" aria-label="Party character"
      style={{
        transform: flip ? "scaleX(-1)" : "scaleX(1)",
        transition: "transform 0.32s ease",
        filter: "drop-shadow(0 7px 7px rgba(43,16,4,0.38))",
        // Speaking gestures grow with the live voice level.
        ["--gesture-amp" as string]: speaking ? `${0.55 + level * 0.85}` : reacting ? "1.15" : "1",
      }}>
      <defs>
        <radialGradient id={`skinGrad-${c}`} cx="0.36" cy="0.3" r="0.85">
          <stop offset="0" stopColor="#fff6e8" />
          <stop offset="0.45" stopColor={skin} />
          <stop offset="1" stopColor={skin} />
        </radialGradient>
        <linearGradient id={`outfitGrad-${c}`} x1="0" y1="0" x2="1" y2="0.35">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.52" />
          <stop offset="0.42" stopColor={outfit} />
          <stop offset="1" stopColor="#1a0f2e" stopOpacity="0.82" />
        </linearGradient>
        <linearGradient id={`pantsGrad-${c}`} x1="0" y1="0" x2="1" y2="0.2">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.3" />
          <stop offset="0.45" stopColor={pants} />
          <stop offset="1" stopColor="#140b24" stopOpacity="0.85" />
        </linearGradient>
      </defs>
      <ellipse cx="60" cy="166" rx="30" ry="5.5" fill="#2b1004" opacity="0.34" />
      <g transform={`translate(60 166) scale(${sx} ${sy}) translate(-60 -166)`}>
        {c === 4 && (
          <path d="M38 84 q-16 30 -10 58 l18 -8 q-6 -26 2 -46 Z M82 84 q16 30 10 58 l-18 -8 q6 -26 -2 -46 Z"
            fill="#ff8fab" stroke={ink} strokeWidth="2.4" strokeLinejoin="round" opacity="0.95" />
        )}
        {leg("a", 50, footL)}
        {leg("b", 70, footR)}
        <g className={breatheClass} style={{ animationDelay: breatheDelay }}>
        {/* torso outfit */}
        <path d="M36 84 q24 -11 48 0 l5 38 q1 10 -9 10 h-40 q-10 0 -9 -10 Z"
          fill={`url(#outfitGrad-${c})`} stroke={ink} strokeWidth="3" strokeLinejoin="round" />
        <ellipse cx="47" cy="102" rx="6.5" ry="19" fill="#ffffff" opacity="0.26"
          transform="rotate(10 47 102)" />
        <ellipse cx="77" cy="112" rx="7" ry="17" fill="#140b24" opacity="0.16"
          transform="rotate(-8 77 112)" />
        {torsoDetail}
        {arms}
        </g>
        {/* head: base lean (toward mic / voice-level bob) outside,
            idle/listening/speaking sway animation inside */}
        <g style={{
          transform: `rotate(${headTilt + (speaking ? (level - 0.35) * 3.2 : 0)}deg) translateY(${speaking ? level * 1.6 : 0}px)`,
          transformOrigin: "60px 82px",
          transition: "transform 90ms ease-out",
        }}>
        <g className={headClass} style={{ animationDelay: headDelay }}>
        <circle cx="26" cy="56" r="7.5" fill={`url(#skinGrad-${c})`} stroke={ink} strokeWidth="2.4" />
        <circle cx="94" cy="56" r="7.5" fill={`url(#skinGrad-${c})`} stroke={ink} strokeWidth="2.4" />
        <ellipse cx="60" cy="53" rx="33" ry="31" fill={`url(#skinGrad-${c})`} stroke={ink} strokeWidth="3" />
        <ellipse cx="45" cy="35" rx="13" ry="7.5" fill="#ffffff" opacity="0.55"
          transform="rotate(-18 45 35)" />
        <ellipse cx="60" cy="80" rx="17" ry="5.5" fill="#b45a2b" opacity="0.13" />
        <circle cx="36" cy="66" r="6" fill="#ff8fa3" opacity="0.7" />
        <circle cx="84" cy="66" r="6" fill="#ff8fa3" opacity="0.7" />
        {brows}
        <g className={state === "still" ? undefined : "char-eyes"} style={{ animationDelay: blinkDelay }}>
          {eyes}
        </g>
        {c !== 6 && c !== 5 && (
          <path d="M60 58 q4 5 0 8" stroke={ink} strokeWidth="2.6" fill="none" strokeLinecap="round" />
        )}
        {mouth}
        {headgear}
        {crown && (
          <path d="M38 12 L48 24 L60 6 L72 24 L82 12 L79 30 L41 30 Z" fill="#ffd23f"
            stroke={ink} strokeWidth="2.6" strokeLinejoin="round" />
        )}
        </g>
        </g>
      </g>
    </svg>
  );
}
