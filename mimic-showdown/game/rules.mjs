import {pitchCurve,pitchSimilarity} from "./pitch.mjs";
import { clips } from "./catalog.mjs";
export { clips };
export const RATE = 16000;
export const maxSamples = Math.max(...clips.map((c) => c.ms)) * 16;
export const byId = new Map(clips.map((c) => [c.id, c]));
export const current = (r) => byId.get(r.deck[Math.max(0, r.round - 1)]);
export const poolFor = (filter) =>
  clips.filter(
    (c) =>
      filter === "all" ||
      filter === c.folder ||
      filter === c.folder + "/" + c.category,
  );
export function deal(filter, first, count, avoid) {
  const pool = poolFor(filter).map((c) => c.id);
  if (!pool.length || (first && !pool.includes(first)))
    throw Error("Choose a voice from this pack.");
  const deck = [];
  let bag = [];
  while (deck.length < count) {
    if (!bag.length) bag = pool.slice();
    let choices = bag.filter((id) => id !== (deck.at(-1) || avoid));
    if (!choices.length) choices = bag;
    const id =
      !deck.length && first
        ? first
        : choices[
            crypto.getRandomValues(new Uint32Array(1))[0] % choices.length
          ];
    bag.splice(bag.indexOf(id), 1);
    deck.push(id);
  }
  return deck;
}
const clamp = (x) => Math.min(1, Math.max(0, x));
export function envelope(pcm) {
  let curve = [];
  for (let i = 0; i < pcm.length; i += 320) {
    let sum = 0;
    for (let j = i; j < Math.min(i + 320, pcm.length); j++)
      sum += (pcm[j] / 32768) ** 2;
    curve.push(Math.sqrt(sum / 320));
  }
  return curve;
}
function features(pcm) {
  const a = pcm.rms || envelope(pcm),
    peak = Math.max(0, ...a),
    cut = Math.max(0.012, 0.21 * peak);
  const curve = a.map((x) => (x >= cut ? x / peak : 0));
  const starts = [];
  let last = -10,
    voice = 0;
  curve.forEach((x, i) => {
    if (x) {
      if (i - last >= 4) starts.push(i);
      voice++;
      last = i;
    }
  });
  return { curve, starts, voice, peak };
}
export const badges = ["+1", "×1.5", "Echo", "Radio", "+5", "+10", "+20"];
export const notes = ["Add 1 to your next valid score.","Multiply your next valid score by 1.5.","Pick a player; their next take will echo into the void.","Pick a player; their next take will sound muffled.","Add 5 to your next valid score.","Add 10 to your next valid score.","Add 20 to your next valid score."];
export const isSabotage = x => x===2||x===3;
function draw(){return crypto.getRandomValues(new Uint32Array(1))[0] % badges.length;}
export function award(result,fx){
 const add={0:1,4:5,5:10,6:20}[fx]||0;
 const points=result.kind!=="valid"?0:fx===1?Math.round(result.value*1.5):result.value+add;
 return {...result,points,fx};
}
export function playbackCopy(pcm,fx){
 if(!isSabotage(fx))return pcm.slice();
 const a=new Int16Array(pcm.length);let y=0,delay=Math.round(RATE*.19);
 for(let i=0;i<pcm.length;i++){
  y+=.13*(pcm[i]-y);
  const v=fx===2?pcm[i]*.72+(pcm[i-delay]||0)*.42+(pcm[i-delay*2]||0)*.22:y;
  a[i]=Math.round(Math.max(-32768,Math.min(32767,v)));
 }
 return a;
}
export function grade(ref, pcm) {
  if (!pcm) return { value: 0, kind: "missing" };
  if (!(pcm instanceof Int16Array) || pcm.length !== ref.ms * 16)
    throw Error("Invalid length");
  const a = features(ref),
    b = features(pcm);
  if (!a.voice) throw Error("Reference has no signal");
  if (b.voice < 5 || b.peak < 0.012) return { value: 0, kind: "quiet" };
  const pitch=pitchCurve(pcm);
  let best = -1,
    parts;
  for (let shift = -6; shift <= 6; shift++) {
    let s = 0,
      xx = 0,
      yy = 0;
    for (let i = 0; i < a.curve.length; i++) {
      const x = a.curve[i],
        y = b.curve[i + shift] || 0;
      s += x * y;
      xx += x * x;
      yy += b.curve[i] ** 2;
    }
    const shape = clamp(s / Math.sqrt(xx * yy));
    // Monotone one-to-one onset matching, 200 ms credit window.
    let prev = Array(b.starts.length + 1).fill(0);
    for (const x of a.starts) {
      const row = [0];
      b.starts.forEach((y, j) => {
        row.push(
          Math.max(
            prev[j + 1],
            row[j],
            prev[j] + clamp(1 - Math.abs(x + shift - y) / 10),
          ),
        );
      });
      prev = row;
    }
    const attacks = prev.at(-1) / Math.max(a.starts.length, b.starts.length);
    const length = Math.min(a.voice, b.voice) / Math.max(a.voice, b.voice);
    const pitchMatch=pitchSimilarity(ref.pitch??[],pitch,shift);
    const value = 35 * shape + 30 * attacks + 10 * length + 25 * pitchMatch;
    if (value > best) {
      best = value;
      parts = { shape, attacks, length, pitch:pitchMatch, shift };
    }
  }
  return { kind: "valid", value: Math.round(Math.min(100, best)), ...parts };
}
export const duration = {
  cue: 1800,

  count: 3000,

  seal: 3500,
  focus: 1000,

  reveal: 3500,
  recap: 3200,
  wheel: 10000,
};
export const total = (p) =>
  p.scores.reduce((s, t) => s + (t.points ?? t.value), 0);
export function winners(players) {
  const max = Math.max(0, ...players.map(total));
  return max ? players.filter((p) => total(p) === max).map((p) => p.id) : [];
}
export const player = (id, name) => ({ id, name, scores: [], ready: false });
export function makeRoom(
  host,
  rounds = 5,
  solo = false,
  filter = "all",
  first = "",
) {
  if (![1, 3, 5, 7].includes(rounds)) throw Error("Choose 1, 3, 5 or 7 rounds");
  return {
    filter,
    first,
    public:false,
    deck: deal(filter, first, rounds),
    host: host.id,
    solo,
    players: [host],
    rounds,
    round: 0,
    version: 1,
    match: 1,
    phase: "lobby",
    at: 0,
    end: null,
    order: [],
    i: 0,
    takes: new Map(),
    fx: {},
    spins: {},
    targets: {},
    sabotage: {},
  };
}
export function join(r, p) {
  if (r.phase !== "lobby" || r.solo || r.players.length >= 5)
    throw Error("Room full or in play");
  if (
    r.players.some(
      (a) => a.id === p.id || a.name.toLowerCase() === p.name.toLowerCase(),
    )
  )
    throw Error("Choose a different name");
  r.players.push(p);
  r.version++;
}
// Shared deterministic deadlines: server and client use exactly the same durations.
function phaseMillis(r, key) {
  return key === "listen" ? current(r).ms + 300
    : key === "take" || key === "play" ? current(r).ms
    : key === "wheel" && r.players.length === 1 ? 4600 : duration[key];
}
export function phase(r, key, at) {
  r.phase = key;
  r.at = at;
  const ms = phaseMillis(r, key);
  r.end = ms ? at + ms : null;
  r.version++;
}
// The recording window is known before countdown polling begins.
export function recordingWindow(s) {
  if (!s || s.end === null) return null;
  const ms = current(s).ms;
  const at = s.phase === "cue" ? s.end + phaseMillis(s,"listen") + duration.count
    : s.phase === "listen" ? s.end + duration.count
    : s.phase === "count" ? s.end
    : s.phase === "take" ? s.at : null;
  return at === null ? null : {at, end:at+ms, ms};
}
// Only predict deterministic presentation phases. Scores, wheel and replay stay server-authoritative.
export function projectRecordingPhase(s, now) {
  const next = {cue:"listen",listen:"count",count:"take",take:"seal"};
  let v=s;
  while(v?.end !== null && next[v?.phase] && now >= v.end) {
    const phase = next[v.phase], at = v.end;
    v = {...v, phase, at, end:at+phaseMillis(v,phase)};
  }
  return v;
}
export function start(r, who, now) {
  if (r.host !== who || r.phase !== "lobby" || !r.players.every((p) => p.ready))
    throw Error("Wait for all players to be ready");
  nextRound(r, now);
}
export function chatOpen(s, now) {
  if (!s || s.solo) return false;
  if (s.phase === "play") return now >= s.end && now < s.end + duration.reveal;
  if (s.end !== null && now >= s.end) return false;
  return ["lobby","cue","reveal","recap","wheel","final"].includes(s.phase);
}
export function chooseTarget(r, id, target, now) {
  if (r.phase !== "wheel" || now < r.at + 2900 || now >= r.end || !isSabotage(r.spins?.[id])) throw Error("No sabotage to assign");
  if (Object.hasOwn(r.targets, id)) throw Error("Choice locked");
  if (target !== "" && (target === id || !r.players.some(p => p.id === target) || Object.values(r.targets).includes(target))) throw Error("Choose another player");
  r.targets[id] = target;
  r.version++;
}
function applySpins(r) {
  if (!r.spins) return;
  r.fx = {};
  r.sabotage = {};
  for (const p of r.players) {
    const spin = r.spins[p.id];
    if (Number.isInteger(spin)&&!isSabotage(spin)) r.fx[p.id] = spin;
    else if (isSabotage(spin)) {
      const target = r.solo || r.players.length === 1 ? p.id : r.targets[p.id];
      if (target) r.sabotage[target] = { by:p.id, effect:spin };
    }
  }
}
export function replayEffect(r,id) { return r.sabotage?.[id]?.effect ?? (isSabotage(r.fx?.[id]) ? r.fx[id] : undefined); }
export function roundWinners(r) {
  const point = p => p.scores[r.round-1]?.points ?? 0;
  const max = Math.max(0,...r.players.map(point));
  return max ? r.players.filter(p=>point(p)===max).map(p=>p.id) : [];
}
function nextRound(r, at) {
  const k = r.round % r.players.length;
  r.round++;
  r.i = 0;
  r.takes.clear();
  r.order = [...r.players.slice(k), ...r.players.slice(0, k)].map((p) => p.id);
  phase(r, "cue", at);
}
export function submit(r, id, match, round, pcm, now) {
  if (match !== r.match || round !== r.round || !r.order.includes(id))
    throw Error("Wrong round");
  if (!["take", "seal"].includes(r.phase) || now >= r.end || now < r.at)
    throw Error("Upload closed");
  if (r.phase === "take" && now < r.end - 350) throw Error("Too early");
  if (!(pcm instanceof Int16Array) || pcm.length !== current(r).ms * 16)
    throw Error("Invalid length");
  if (r.takes.has(id)) {
    if (!r.takes.get(id).every((v, i) => pcm[i] === v))
      throw Error("Attempt already locked");
    return false;
  }
  r.takes.set(id, pcm.slice());
  if (
    r.phase === "seal" &&
    r.uploadSlackMs &&
    r.takes.size === r.order.length
  ) {
    r.end = Math.min(r.end, Math.max(r.at + duration.seal, now + 350));
  }
  r.version++;
  return true;
}
export function tick(r, now, resolveScore) {
  while (r.end !== null && now >= r.end) {
    const at = r.end;
    switch (r.phase) {
      case "cue":
        phase(r, "listen", at);
        break;
      case "listen":
        phase(r, "count", at);
        break;
      case "count":
        phase(r, "take", at);
        break;
      case "take":
        phase(r, "seal", at);
        // Slow networks get a bounded grace window only while a recording is outstanding.
        if (r.uploadSlackMs && r.takes.size < r.order.length)
          r.end += r.uploadSlackMs;
        break;
      case "seal":
        phase(r, "focus", at);
        break;
      case "focus":
        phase(r, "play", at);
        break;
      case "play": {
        const id = r.order[r.i],
          p = r.players.find((q) => q.id === id);
        if (p.scores.length === r.round - 1)
          p.scores.push(
            award(
              resolveScore
                ? resolveScore(id, r.round)
                : grade(current(r), r.takes.get(id)),
              r.fx[id],
            ),
          );
        phase(r, "reveal", at);
        break;
      }
      case "reveal":
        if (r.i + 1 < r.order.length) {
          r.i++;
          phase(r, "focus", at);
        } else {
          r.takes.clear();
          phase(r, "recap", at);
        }
        break;
      case "recap":
        if (r.round === r.rounds) phase(r, "final", at);
        else if(r.rounds===7){r.fx={};r.spins={};r.targets={};r.sabotage={};nextRound(r,at);}
        else {
          r.spins = Object.fromEntries(r.players.map((p) => [p.id, draw()]));
          r.targets = {};
          phase(r, "wheel", at);
        }
        break;
      case "wheel":
        applySpins(r);
        nextRound(r, at);
        break;
      default:
        throw Error("Invalid phase");
    }
  }
  return r;
}
export function rematch(r, id) {
  if (r.phase !== "final" || id !== r.host) throw Error("Host only at the end");
  r.match++;
  r.deck = deal(r.filter, r.first, r.rounds, r.deck.at(-1));
  r.fx = {}; r.spins = {}; r.targets = {}; r.sabotage = {};
  r.round = 0;
  r.i = 0;
  r.order = [];
  r.takes.clear();
  for (const p of r.players) {
    p.ready = false;
    p.scores = [];
  }
  phase(r, "lobby", 0);
}
export function snapshot(r, me, now) {
  const { takes, spins, targets, sabotage, fx, ...state } = r;
  const active = ["play","reveal"].includes(r.phase) ? r.order[r.i] : null;
  // Secret choices and effects never go into the other players' state.
  const revealed = active && sabotage?.[active] ? {[active]:sabotage[active]} : {};
  return {
    ...state,
    fx: Object.fromEntries(Object.entries(fx).filter(([id]) => id === me || id === active)),
    spins: { [me]: spins?.[me] ?? (r.phase === "wheel" ? fx[me] : undefined) },
    target: targets?.[me],
    sabotage: revealed,
    players: r.players.map((p) => ({ ...p, scores: [...p.scores] })),
    me,
    now,
    received: [...takes.keys()],
  };
}
export function clock(view, now) {
  const span = view.end === null ? 0 : view.end - view.at;
  const left = span ? Math.max(0, view.end - now) : 0;
  return {
    left,
    progress: span ? clamp(1 - left / span) : 0,
    seconds: Math.ceil(left / 1000),
  };
}

// Largest remainders keep the displayed parts equal to the single rounded total.
export function partsFor(result) {
  if (result?.kind !== "valid") return [0, 0, 0, 0];
  const values = [
    30 * result.attacks,
    35 * result.shape,
    10 * result.length,
    25 * (result.pitch??result.pattern??0),
  ];
  const parts = values.map(Math.floor);
  const order = [0, 1, 2, 3].sort(
    (a, b) => values[b] - parts[b] - (values[a] - parts[a]),
  );
  const missing = result.value - parts.reduce((a, b) => a + b, 0);
  for (let j = 0; j < missing; j++) parts[order[j]]++;
  return parts;
}
