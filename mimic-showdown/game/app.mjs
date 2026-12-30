import {uiSfx,scoreTier,stageFX} from "./effects.mjs";
import {RoomChat} from "./chat.mjs";
import {spinState,drawWheel} from "./wheel.mjs";
import {mountLounge,COLORS} from "./lounge.mjs";
import { grade, playbackCopy, badges, notes } from "./rules.mjs";
let estimate;
import { partsFor } from "./rules.mjs";
import {
  RATE,
  clips,
  byId,
  current,
  poolFor,
  envelope,
  player,
  makeRoom,
  submit,
  start,
  tick,
  clock,
  rematch,
  total,
  winners,
  snapshot, chooseTarget, replayEffect, roundWinners, chatOpen, isSabotage, deal,
} from "./rules.mjs";
const $ = (id) => document.getElementById(id);
const pack = $("pack"),
  first = $("first");
const cap = (s) =>
  s.replace(/-/g, " ").replace(/\b[a-z]/g, (c) => c.toUpperCase());
const languages = {
  ja: "Japanese",
  en: "English",
  hi: "Hindi",
  es: "Spanish",
  te: "Telugu",
};
for (const folder of new Set(clips.map((c) => c.folder))) {
  const pool = poolFor(folder),
    group = document.createElement("optgroup");
  group.label = pool[0].pack;
  const prefix = folder === "extra-pack" ? "Extra" : "Pop Culture";
  group.append(new Option(prefix + " · All (" + pool.length + ")", folder));
  for (const cat of new Set(pool.map((c) => c.category))) {
    const key = folder + "/" + cat;
    group.append(
      new Option(
        prefix + " · " + cap(cat) + " (" + poolFor(key).length + ")",
        key,
      ),
    );
  }
  pack.append(group);
}
function choices() {
  first.replaceChildren(new Option("Random from selection", ""));
  for (const c of poolFor(pack.value))
    first.append(
      new Option(
        (c.folder === "extra-pack" ? "Extra " : "") +
          cap(c.category) +
          " · " +
          c.title +
          " · " +
          c.language.toUpperCase(),
        c.id,
      ),
    );
}
pack.onchange = choices;
choices();
$("lobby-pack").replaceChildren(...Array.from(pack.children,n=>n.cloneNode(true)));
let sfxEnabled=true;
try{sfxEnabled=localStorage.getItem("parade-sfx")!=="off";}catch{}
$("sfx-toggle").checked=sfxEnabled;
$("sfx-toggle").onchange=()=>{sfxEnabled=$("sfx-toggle").checked;try{localStorage.setItem("parade-sfx",sfxEnabled?"on":"off");}catch{}};
$("settings").onclick=()=>$("settings-dialog").showModal();
$("close-settings").onclick=()=>$("settings-dialog").close();
const sfx=(kind,value)=>{if(sfxEnabled)uiSfx(ac,kind,value);};
async function loadPublicRooms(){try{
 const rooms=await (await fetch(new URL("public",base),{cache:"no-store"})).json(),list=$("public-rooms");list.replaceChildren();
 if(!Array.isArray(rooms)||!rooms.length)return;
 const title=document.createElement("small");title.textContent="PUBLIC ROOMS";list.append(title);
 for(const r of rooms){const b=document.createElement("button");b.type="button";b.textContent=r.code+" · "+r.count+"/5 · "+r.rounds+" rounds";b.onclick=()=>$("code").value=r.code;list.append(b);}
}catch{}}
async function selectLobbyPack(filter){try{if(local){room.filter=filter;room.first="";room.deck=deal(filter,"",room.rounds);room.version++;update();}else await request("pack",{filter});}catch(e){note(e.message);}}
$("lobby-pack").onchange=()=>selectLobbyPack($("lobby-pack").value);
$("all-voices").onclick=()=>selectLobbyPack("all");
$("visibility").onclick=async()=>{try{await request("visibility",{public:!view.public});}catch(e){note(e.message);}};
let ratingMatch="";
function showRatings(s){
 const k=(session?.code||"solo")+"."+s.match;if(ratingMatch===k)return;ratingMatch=k;
 $("ratings").hidden=false;const list=$("rating-list");list.replaceChildren();
 const used=new Map(s.deck.map(id=>{const c=byId.get(id);return [c.folder,c.pack];}));
 for(const [folder,name] of used){const row=document.createElement("div"),label=document.createElement("b");label.textContent=name;row.append(label);
 for(const rating of ["like","report"]){const b=document.createElement("button");b.textContent=rating==="like"?"♥ LIKE":"REPORT";b.onclick=async()=>{try{
 if(local){localStorage.setItem("parade-pack-rating-"+folder,rating);b.textContent=rating==="like"?"♥ LIKED":"REPORT SAVED";}
 else {await request("rate",{pack:folder,rating});b.textContent=rating==="like"?"♥ LIKED":"REPORTED";}
 for(const other of row.querySelectorAll("button"))other.disabled=true;
 }catch(e){note(e.message);}};row.append(b);}list.append(row);}
}
$("close-ratings").onclick=()=>$("ratings").hidden=true;
const voices = new Map(),
  downloads = new Map();
function loadVoice(id) {
  if (voices.has(id)) return Promise.resolve(voices.get(id));
  if (downloads.has(id)) return downloads.get(id);
  const c = byId.get(id);
  const task = (async () => {
    const res = await fetch(
      new URL("./voices/" + c.folder + "/" + id + ".mp3?v=" + c.sha.slice(0, 12), voiceRoot),
      { signal: AbortSignal.timeout(18000) },
    );
    if (!res.ok) throw Error("Voice download failed");
    const bytes = await res.arrayBuffer();
    const digest = Array.from(
      new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
      (x) => x.toString(16).padStart(2, "0"),
    ).join("");
    if (digest !== c.sha) throw Error("Voice checksum mismatch");
    const audio = await ac.decodeAudioData(bytes);
    if (!audio.length || audio.duration > c.ms / 1000 + 0.1)
      throw Error("Invalid audio duration");
    voices.set(id, audio);
    return audio;
  })()
    .catch(() => {
      throw Error(
        "Couldn’t load " + c.title + ". Check your connection and retry.",
      );
    })
    .finally(() => downloads.delete(id));
  downloads.set(id, task);
  return task;
}
async function preload(s) {
  const ids = [...new Set(s.deck.slice(Math.max(0, s.round - 1)))];
  for (const id of voices.keys()) if (!s.deck.includes(id)) voices.delete(id);
  for (let i = 0; i < ids.length; i += 3)
    await Promise.all(ids.slice(i, i + 3).map(loadVoice));
}
// GitHub Pages hosts the same static game; only room commands use the live backend.
const githubPages = location.origin === "https://aghaali97.github.io";
const base = new URL(githubPages ? "https://mimic-showdown.sssh-abd-6291.chatgpt.site/room-api/" : "./room-api/", location.href);
const voiceRoot = githubPages ? new URL("../",import.meta.url) : new URL("./",import.meta.url);
$("online").hidden = true;
const reduce = matchMedia("(prefers-reduced-motion: reduce)");
let ac,
  stream,
  gate,
  analyser,
  source,
  local,
  room,
  view,
  session,
  interval,
  epoch = 0;
let offset = Date.now() - performance.now(),
  key = "",
  curve = [],
  previous = "",
  pending,
  arm = "",
  didPlay = "",
  unlock = false;
const now = () => performance.now() + offset;
let lounge, menuLounge, chat;
function updateChat(){
  if(!view)return;
  const button=$("voice-chat");button.hidden=local||!stream;
  if(button.hidden)return;
  chat?.update(document.hidden?null:view);
  const open=chat?.open, connected=chat?.connected||0;
  const status=!chat?"Chat unavailable":!chat.manual?"Chat off":!chatOpen(view,now())?"Chat muted":connected?"Chat live · "+connected:chat.failed?"Chat unavailable · retry":view.players.length===1?"Chat ready":"Chat connecting…";
  if(button.textContent!==status)button.textContent=status;
  button.disabled=!chat;
  button.setAttribute("aria-pressed",String(!!chat?.manual));
  button.dataset.live=String(!!open&&connected>0);
  button.title="Toggle live room voice chat (does not affect recorded challenge)";
}
$("voice-chat").onclick=()=>{chat?.toggle();updateChat();};
const modeLabels={practice:["Solo practice","Enter lounge","Your recordings stay on this device in solo practice."],create:["Create room","Create & enter lounge","Choose your pack and invite friends with a room code."],join:["Join room","Join & enter lounge","The host chooses rounds and voices. Enter their room code."]};
function configureMenu(mode){
 const labels=modeLabels[mode];if(!labels)return;
 $("mode-select").hidden=true;$("form").hidden=false;
 $("menu-intro").textContent="Get ready for the lounge.";
 $("setup-title").textContent=labels[0];$("enter-game").textContent=labels[1];$("enter-game").value=mode;
 $("mode-description").textContent=labels[2];
 $("join-field").hidden=mode!=="join";$("code").required=mode==="join";$("host-config").hidden=mode==="join";$("host-config").open=false;
 if(mode==="join")loadPublicRooms();updateMenuSummary();$("name").focus({preventScroll:true});
}
function updateMenuSummary(){const name=$("pack").selectedOptions[0]?.textContent||"All voices";$("setup-summary").textContent=$("rounds").value+($("rounds").value==="1"?" round · ":" rounds · ")+name;}
document.querySelectorAll("[data-mode]").forEach(button=>button.addEventListener("click",()=>configureMenu(button.dataset.mode)));
$("back-menu").onclick=()=>{$("form").hidden=true;$("mode-select").hidden=false;$("menu-intro").textContent="Choose how you want to play.";$("code").required=false;document.querySelector('[data-mode="practice"]').focus({preventScroll:true});};
$("rounds").addEventListener("change",updateMenuSummary);$("pack").addEventListener("change",updateMenuSummary);
updateMenuSummary();
try{menuLounge=mountLounge($("menu-stage"),now);menuLounge?.update({phase:"lobby",at:0,end:null,round:0,players:[{id:"menuA",name:"",scores:[]},{id:"menuB",name:"",scores:[]}],order:[],received:[],fx:{}});}catch{}

const read = (f) => {
  try {
    return JSON.parse(sessionStorage.getItem(f));
  } catch {
    return null;
  }
};
function store(v) {
  try {
    v
      ? sessionStorage.setItem("parade", JSON.stringify(v))
      : sessionStorage.removeItem("parade");
  } catch {}
}
function note(t) {
  $("message").textContent = t;
  $("alert").hidden = false;
}
$("dismiss").onclick = () => ($("alert").hidden = true);
async function request(path, data = {}, headers = {}) {
  const binary = data instanceof ArrayBuffer;
  const res = await fetch(new URL(path, base), {
    method: "POST",
    headers: {
      "Content-Type": binary ? "application/octet-stream" : "application/json",
      ...(session ? { "X-Room": session.code, "X-Seat": session.key } : {}),
      ...headers,
    },
    body: binary ? data : JSON.stringify(data),
    signal: AbortSignal.timeout(16500),
  });
  if (!res.ok) {
    const e = Error((await res.json()).error);
    e.status = res.status;
    throw e;
  }
  return path === "listen"
    ? new Int16Array(await res.arrayBuffer())
    : res.json();
}
async function sync() {
  const samples = [];
  for (let i = 0; i < 4; i++) {
    const a = performance.now(),
      r = await fetch(new URL("time", base), {
        cache: "no-store",
        signal: AbortSignal.timeout(4500),
      }),
      t = await r.json(),
      b = performance.now();
    samples.push({ rtt: b - a, off: t.now - (a + b) / 2 });
  }
  offset = samples.sort((a, b) => a.rtt - b.rtt)[0].off;
}
async function poll(e) {
  let version = -1;
  while (e === epoch) {
    try {
      const s = await request("state", { version });
      if (e !== epoch) return;
      if (version !== s.version) paint(s);
      version = s.version;
      // Play cues and arm the recorder in advance. Poll closer to the next deadline.
      const ms =
        s.end === null ? 950 : Math.min(850, Math.max(65, s.end - now() + 15));
      await new Promise((r) => setTimeout(r, ms));
    } catch (err) {
      if (e !== epoch) return;
      if (err.status === 401) {
        stopMic();
        store(null);
        location.reload();
        return;
      }
      $("status").textContent = "Reconnecting…";
      await new Promise((r) => setTimeout(r, 900));
      version = -1;
    }
  }
}
function update() {
  if (!room) return;
  tick(room, now());
  if (view?.version !== room.version) paint(snapshot(room, "a", now()));
}
function openGame() {
  menuLounge?.dispose();menuLounge=null;
  window.scrollTo(0, 0);
  $("home").hidden = true;
  $("game").hidden = false;
  if (local) {
    update();
    interval = setInterval(update, 25);
  } else poll(++epoch);
}
async function context() {
  if (!ac) ac = new AudioContext();
  await ac.resume();
}
let padTone,
  padVolume,
  connecting = false;
const pad = $("pad");
function padDown() {
  if (!padVolume || view?.phase !== "take" || now() >= view.end) return;
  padVolume.gain.setTargetAtTime(0.3, ac.currentTime, 0.005);
  pad.classList.add("pressed");
}
function padUp() {
  if (padVolume) padVolume.gain.setTargetAtTime(0, ac.currentTime, 0.008);
  pad.classList.remove("pressed");
}
pad.onpointerdown = (e) => {
  if (!e.isPrimary || e.button !== 0) return;
  pad.setPointerCapture(e.pointerId);
  padDown();
};
pad.onlostpointercapture = pad.onpointerup = pad.onpointercancel = padUp;
pad.oncontextmenu = (e) => e.preventDefault();
window.addEventListener("blur", padUp);
window.addEventListener("keydown", (e) => {
  if (
    !pad.hidden &&
    (e.code === "Space" || (e.code === "Enter" && e.target === pad))
  ) {
    e.preventDefault();
    if (!e.repeat) padDown();
  }
});
window.addEventListener("keyup", (e) => {
  if (e.code === "Space" || e.code === "Enter") padUp();
});
function connectPad() {
  // A continuous noise source ensures the audio worklet also receives silence between taps.
  const buffer = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
  const channel = buffer.getChannelData(0);
  for (let i = 0; i < channel.length; i++) channel[i] = Math.random() * 2 - 1;
  padVolume = ac.createGain();
  padVolume.gain.value = 0;
  padTone = ac.createBufferSource();
  padTone.buffer = buffer;
  padTone.loop = true;
  padTone.connect(padVolume);
  padVolume.connect(ac.destination);
  padTone.start();
  return padVolume;
}
async function mic(usePad = false) {
  await context();
  if (padVolume || stream?.getAudioTracks()[0]?.readyState === "live") return;
  if ((!usePad && !navigator.mediaDevices?.getUserMedia) || !ac.audioWorklet)
    throw Error("Microphone needs HTTPS or localhost and a current browser.");
  if (!gate) {
    await ac.audioWorklet.addModule(new URL("./capture.mjs",import.meta.url));
    gate = new AudioWorkletNode(ac, "capture");
    const mute = ac.createGain();
    mute.gain.value = 0;
    gate.connect(mute).connect(ac.destination);
    gate.port.onmessage = async ({ data }) => {
      if (data.id !== arm || !view || !["take", "seal"].includes(view.phase))
        return;
      const N = current(view).ms * 16,
        samples = new Int16Array(N),
        ratio = ac.sampleRate / RATE;
      for (let i = 0; i < N; i++) {
        const a = Math.round(i * ratio),
          b = Math.round((i + 1) * ratio);
        let v = 0;
        for (let j = a; j < b; j++) v += data.pcm[j] || 0;
        samples[i] = Math.max(
          -32768,
          Math.min(32767, Math.round((v * 32767) / Math.max(1, b - a))),
        );
      }
      estimate = grade(current(view), samples);
      pending = { samples, match: view.match, round: view.round };
      await upload(pending);
    };
  }
  if (!usePad)
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: false,
        autoGainControl: false,
      },
      video: false,
    });
  const src = usePad ? connectPad() : ac.createMediaStreamSource(stream);
  analyser = ac.createAnalyser();
  analyser.fftSize = 512;
  src.connect(analyser);
  src.connect(gate);
  if (!usePad)
    stream.getAudioTracks()[0].onended = () => {
      unlock = false;
      if (view) paint(view);
      note("Mic disconnected. Use Enable mic to resume.");
    };
  unlock = true;
  if(!local&&!usePad&&stream&&typeof RTCPeerConnection!=="undefined"&&!chat){
    chat=new RoomChat({ac,stream,request,now,me:session.id,notify:updateChat});
  }
  updateChat();
}
function stopMic() {
  chat?.close();chat=null;
  padUp();
  padTone?.stop();
  padTone?.disconnect();
  padVolume?.disconnect();
  padTone = padVolume = null;
  pad.hidden = true;
  gate?.port.postMessage(null);
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  unlock = false;
  arm = "";
}
async function upload(attempt) {
  if (!attempt || attempt.busy) return;
  attempt.busy = true;
  const { samples, match, round } = attempt;
  try {
    if (local) {
      tick(room, now());
      submit(room, "a", match, round, samples, now());
      update();
    } else
      await request("take", samples.buffer, {
        "X-Match": String(match),
        "X-Round": String(round),
      });
    if (pending === attempt) pending = null;
  } catch {
    if (pending === attempt && view?.phase === "seal" && now() + 400 < view.end)
      setTimeout(() => {
        if (pending === attempt) upload(attempt);
      }, 300);
  } finally {
    attempt.busy = false;
  }
}
let outputMeter, stageMeter, audibleId;
const signal = new Float32Array(256);
function play(samples, at, id) {
  if (!ac || ac.state !== "running" || didPlay === id) return;
  const delta = (at - now()) / 1000;
  if (-delta >= (samples.duration ?? samples.length / RATE)) return;
  let b;
  if (samples instanceof AudioBuffer) b = samples;
  else {
    b = ac.createBuffer(1, samples.length, RATE);
    const data = b.getChannelData(0);
    for (let i = 0; i < samples.length; i++) data[i] = samples[i] / 32768;
  }
  source?.stop();
  source = ac.createBufferSource();
  source.buffer = b;
  if (!outputMeter) {
    outputMeter = ac.createAnalyser();
    outputMeter.fftSize = signal.length;
    outputMeter.connect(ac.destination);
    stageMeter=ac.createAnalyser();stageMeter.fftSize=2048;stageMeter.connect(outputMeter);
  }
  source.connect(stageMeter);lounge?.meter(stageMeter,ac.sampleRate);
  source.start(ac.currentTime + Math.max(0, delta), Math.max(0, -delta));
  didPlay = id;
}
let cached,
  loading = false;
function media() {
  const s = view;
  if (!s || !ac || ac.state !== "running") return;
  const id = [s.match, s.round].join("."),
    who = s.order[s.i],
    clip = id + "/" + who;
  if (s.phase === "cue" || s.phase === "listen") {
    const c = current(s),
      audio = voices.get(c.id);
    if (audio) play(audio, s.phase === "cue" ? s.end : s.at, id + "ref");
    else
      loadVoice(c.id)
        .then(() => {
          if (view === s) media();
        })
        .catch((e) => note(e.message));
  }
  if (
    (s.phase === "count" || s.phase === "take") &&
    gate &&
    (stream || padVolume) &&
    arm !== id &&
    !s.received.includes(s.me)
  ) {
    const at = s.phase === "count" ? s.end : s.at;
    if (now() - at > 250) return;
    arm = id;
    gate.port.postMessage({
      id,
      start: ac.currentTime + (at - now()) / 1000,
      seconds: current(s).ms / 1000,
    });
  }
  if (["focus", "play"].includes(s.phase) && s.received.includes(who)) {
    if (cached?.id === clip) {
      curve = envelope(cached.pcm);
      play(cached.pcm, s.phase === "focus" ? s.end : s.at, clip);
    } else if (!loading) {
      loading = true;
      const req = local
        ? Promise.resolve(room.takes.get(who))
        : request("listen", { id: who, round: s.round, match: s.match });
      req
        .then((pcm) => {
          if (
            view?.match === s.match &&
            view.round === s.round &&
            view.i === s.i &&
            ["focus", "play"].includes(view.phase)
          ) {
            cached = { id: clip, pcm: local ? playbackCopy(pcm, replayEffect(room,who)) : pcm };
            media();
          }
        })
        .catch(() => note("Replay unavailable on this device."))
        .finally(() => (loading = false));
    }
  }
}
function paint(s) {
  view = s;
  try{lounge??=mountLounge($("lounge"),now);lounge?.update(s);if(stageMeter&&ac)lounge?.meter(stageMeter,ac.sampleRate);}catch(e){console.warn("Lounge view fallback",e.message);}
  const voice = current(s);
  const k = [s.match, s.round, s.phase, s.i].join("/");
  const me = s.players.find((p) => p.id === s.me),
    p = s.players.find((p) => p.id === s.order[s.i]),
    host = s.me === s.host;
  const phase = s.phase,
    h = phase === "lobby",
    f = phase === "final",
    show = ["focus", "play", "reveal"].includes(phase);
  const result = p?.scores[s.round - 1],
    breakdown = partsFor(result),
    high = winners(s.players),
    got = s.received.includes(s.me);
  const ranked=[...s.players].sort((a,b)=>total(b)-total(a));
  const topRound=roundWinners(s);
  const names = s.players.filter((p) => high.includes(p.id)).map((p) => p.name);
  $("game").dataset.phase = phase;
  $("phase-hud").textContent=({lobby:"LOBBY",cue:"ANNOUNCE",listen:"REVEAL",count:"RECORDING",take:"RECORDING",seal:"ANALYZING",focus:"PLAYBACK",play:"PLAYBACK",reveal:"SCORING",recap:"ROUND COMPLETE",wheel:"WHEEL",final:"RESULTS"})[phase];
  $("lobby-packs").hidden=!h;$("lobby-players").hidden=!h;
  $("lobby-code").textContent=local?"SOLO":session?.code||"";
  $("visibility").hidden=local;$("visibility").disabled=!host;$("visibility").textContent=s.public?"PUBLIC":"PRIVATE";
  $("lobby-pack").value=s.filter;$("lobby-pack").disabled=!host||s.players.some(p=>p.ready);$("all-voices").disabled=$("lobby-pack").disabled;
  $("lobby-list").replaceChildren(...s.players.map(q=>{const e=document.createElement("div");e.textContent=(q.ready?"✓ ":"○ ")+q.name;return e;}));
  $("select-icons").hidden=phase!=="cue";
  $("performer-name").hidden=!["focus","play"].includes(phase);
  $("performer-name").textContent=p?.name||"";
  $("ratings").hidden=phase!=="final"||$("ratings").hidden;
  $("standings").hidden=!f;
  if(f){showRatings(s);$("standings").replaceChildren(...ranked.map((p,i)=>{const e=document.createElement("div");e.textContent=(i+1)+". "+p.name+" · "+total(p)+" pts";return e;}));}
  if(phase!=="reveal"){$("bonus-line").hidden=true;delete $("field").dataset.tier;}

  $("tag").textContent = "ROUND " + (h?0:s.round) + " / " + s.rounds;
  $("roster").replaceChildren(
    ...s.players.map((q,index) => {
      const el = document.createElement("div"),
        n = document.createElement("b"),
        v = document.createElement("span");
      n.textContent = q.id === me.id ? "You" : q.name;
      el.title = q.name;el.dataset.seat=q.id;const speaking=document.createElement("span");speaking.className="speaking";speaking.textContent="◖))";speaking.hidden=true;el.append(speaking);
      v.className="total";v.textContent = h ? (q.ready ? "✓" : "…") : total(q);
      if(["recap","wheel","final"].includes(phase)){n.textContent=(q.id===me.id?"You":q.name)+" #"+(ranked.findIndex(x=>total(x)===total(q))+1);if(topRound.includes(q.id))el.dataset.roundWinner="true";}
      el.className =
        "seat" +
        ((show && p.id === q.id) || (f && high.includes(q.id)) ? " on" : "");
      const icon=document.createElement("span");icon.className="portrait";icon.style.setProperty("--shirt",COLORS[index%COLORS.length]);const head=document.createElement("i");head.className="portrait-head";icon.append(head);el.append(icon,n,v);
      return el;
    }),
  );
  if (k !== key) {
    if(phase==="cue"&&s.round===1&&now()-s.at<1000){stageFX($("vfx"),"entrance",0,1,reduce.matches);sfx("applause");}
    if(phase==="reveal"){lastRoll=-1;lockKey="";$("bonus-line").hidden=true;}

    if (["lobby", "cue", "recap", "final"].includes(phase)) {
      cached = null;
      pending = null;
      arm = "";
    }
    if (phase === "final") stopMic();
    if (phase === "lobby" && ac) preload(s).catch(() => {});
    if (phase === "recap" || phase === "final") {
      source?.disconnect();
      source = null;
    }
    if (phase === "seal" && pending && !got) upload(pending);
    curve = ["cue", "listen", "count", "take"].includes(phase) ? voice.rms : [];
    const a = show ? p.name : "",
      missing = show && !s.received.includes(p.id);
    const states = {
      lobby: [
        (s.filter === "all"
          ? "All packs"
          : (s.filter.startsWith("extra") ? "Extra" : "Pop Culture") +
            (s.filter.includes("/") ? " · " + cap(voice.category) : "")) +
          " · " +
          s.rounds +
          " round" +
          (s.rounds === 1 ? "" : "s"),
        local ? "Solo practice" : "Room " + (session?.code || ""),
        local
          ? "Enable your mic, then start. A single take is recorded after each countdown. Your voice stays in this tab."
          : "Enable your mic to record takes and join live voice chat with friends. Use headphones. Toggle chat separately any time.",
      ],
      cue: [
        "ANNOUNCE",
        "",
        "Round "+s.round+" - get ready, a sound is being picked...",
      ],
      listen: [
        voice.pack,
        voice.title,
        "Listen carefully to the demo",
      ],
      count: ["GET READY", "3", "Everyone at once - one shot only!"],
      take: ["RECORDING", "GO!", "Everyone at once - one shot only!"],
      seal: [
        "PROCESSING",
        "Analyzing…",
        "Scoring each recording. Get ready for spotlight replay.",
      ],
      focus: [
        "PLAYBACK",
        "",
        missing ? "No recording arrived." : "Listen to the next take.",
      ],
      play: [
        "PLAYBACK",
        "",
        missing ? "Missed take" : "The score follows playback.",
      ],
      reveal: [
        a,
        "0 / 100",
        result?.kind === "valid"
          ? "Timing " + breakdown[0] + "/30 · Shape " + breakdown[1] + "/35 · Length " + breakdown[2] + "/10 · Pitch " + breakdown[3] + "/25"
          : result?.kind === "quiet" ? "No audible voice · 0 points" : "No recording received · 0 points",
      ],
      wheel: ["BONUS / SABOTAGE", "Your spin", "The wheel decides your next-round effect."],
      recap: [
        "ROUND COMPLETE",
        topRound.length===1 ? s.players.find(q=>q.id===topRound[0]).name+" takes the round!" : topRound.length>1 ? "Round tied!" : "Round complete",
        s.round < s.rounds
          ? "Next voice coming up."
          : "Final scores coming up.",
      ],
      final: [
        "FINAL SCORES",
        local
          ? total(me) + " points"
          : names.length > 1
            ? "Shared win"
            : names.length
              ? names[0] + " wins"
              : "No winner",
        local
          ? "Your rounds · " + me.scores.map((z) => z.points).join(" / ")
          : names.length > 1
            ? names.join(" + ")
            : "Totals include wheel bonuses.",
      ],
    };
    let [label, title, hint] = states[phase];

    if (phase === "seal" && estimate)
      hint = "Your take is analyzed. Wait for everyone’s spotlight replay.";
    if (phase === "play" && !missing && s.sabotage?.[p.id]){
      const sab=s.sabotage[p.id], by=s.players.find(q=>q.id===sab.by);
      label="SABOTAGE! "+badges[sab.effect];
      hint=(by?.id===p.id?"Wheel twist":(by?.name||"Another player")+" sabotaged "+p.name)+" · original take scored";
    }
    if (phase === "reveal" && result?.kind === "valid") {

      if (p.id === s.me && estimate && estimate.value !== result.value)
        note("Score differs from device estimate. Room result used.");
    }
    if (phase === "recap") estimate = null;
    $("label").textContent = label;
    $("title").textContent = title;
    $("hint").textContent = hint;
    if (!reduce.matches && !["reveal","count","take"].includes(phase))
      $("title").animate(
        [
          { opacity: 0.55, transform: "translateY(6px)" },
          { opacity: 1, transform: "none" },
        ],
        { duration: 200, easing: "cubic-bezier(.2,.7,.3,1)" },
      );
    key = k;
  }
  $("record-meter").hidden=phase!=="take";
  if(phase!=="take")$("mic-level").style.width="0%";
  if(phase!=="wheel"){$("target-panel").hidden=true;targetKey="";}
  updateChat();
  const btn = $("action");
  btn.hidden = false;
  btn.disabled = false;
  $("status").textContent = h
    ? s.players.filter((p) => p.ready).length +
      " / " +
      s.players.length +
      " ready"
    : f
      ? "Mic off"
      : phase === "seal"
        ? got
          ? "Take received"
          : "Waiting for upload"
        : "";
  if (f) {
    btn.textContent = host ? "Play again" : "Waiting for host";
    btn.disabled = !host;
  } else if (
    !unlock ||
    (!padVolume && stream?.getAudioTracks()[0]?.readyState !== "live") ||
    ac?.state !== "running" ||
    (h && !me.ready)
  )
    btn.textContent = "Enable mic";
  else if (h && host) {
    btn.textContent = "START GAME";
    btn.disabled =
      !s.players.every((p) => p.ready) || (!local && s.players.length < 1);
  } else if (h) {
    btn.textContent = "Unready";
  } else btn.hidden = true;
  $("usepad").hidden = !(h && !unlock);
  $("usepad").disabled = connecting;
  if (h && !unlock)
    $("hint").textContent = local
      ? "Use your mic to copy each sound, or choose the pad to play without a mic. Solo takes stay on this device."
      : "Enable your mic to record and speak live with room members, or use the pad without a mic. Headphones recommended.";
  if (h && padVolume)
    $("hint").textContent =
      "Pad ready · Mic off. After the countdown, hold and release the sound button or Space to match the rhythm." +
      (local ? "" : " Your pad take is shared with this room.");
  else if (h && unlock)
    $("hint").textContent = local
      ? "Mic ready. Imitate the sound after the countdown."
      : "Mic ready. Each player gets one take after the countdown.";
  pad.hidden = !(padVolume && phase === "take");
  if (pad.hidden) padUp();
  if (padVolume && phase === "count")
    $("hint").textContent =
      "Get ready to hold and release the sound button or Space.";
  if (!pad.hidden) {
    $("label").textContent = "RHYTHM PAD";
    $("hint").textContent = "Hold the button or Space for each burst of sound.";
  }
  if (connecting) btn.disabled = true;
  if (h && unlock && !me.ready) {
    btn.disabled = true;
    btn.textContent = "Connecting…";
  }
  media();
}
$("form").onsubmit = async (e) => {
  e.preventDefault();
  const type = e.submitter?.value || "practice";
  const name = $("name").value.trim(),
    rounds = Number($("rounds").value),
    code = $("code").value.trim().toUpperCase();
  if (!name) return note("Enter your name.");
  if (type === "join" && code.length !== 6)
    return note("Enter a six-character room code.");
  const buttons = [...$("form").querySelectorAll("button")];
  buttons.forEach((b) => (b.disabled = true));
  try {
    await context();
    local = type === "practice";
    if (local)
      room = makeRoom(player("a", name), rounds, true, pack.value, first.value);
    else {
      await sync();
      session = await request(type, {
        name,
        rounds,
        code,
        filter: pack.value,
        first: first.value,
      });
      store(session);
    }
    openGame();
  } catch (e) {
    note(e.message);
  } finally {
    buttons.forEach((b) => (b.disabled = false));
  }
};
$("usepad").onclick = $("action").onclick = async (event) => {
  if (connecting) return;
  const usePad = event.currentTarget === $("usepad");
  const t = $("action").textContent;
  $("usepad").disabled = true;
  $("action").disabled = true;
  try {
    if (t === "Enable mic") {
      connecting = true;
      $("alert").hidden = true;
      $("status").textContent = "Loading clips…";
      await context();
      await mic(usePad);
      await preload(view);
      if (view.phase === "lobby") {
        if (local) {
          room.players[0].ready = true;
          room.version++;
        } else await request("ready", { ready: true });
      }
      connecting = false;
      paint(view);
    } else if (t === "Unready") {
      stopMic();
      await request("ready", { ready: false });
    } else if (t === "START GAME") {
      await context();
      await preload(view);
      if (local) start(room, "a", now());
      else await request("start");
    } else if (t === "Play again") {
      if (local) rematch(room, "a");
      else await request("rematch");
    }
    update();
  } catch (e) {
    if (connecting) {
      stopMic();
      connecting = false;
      paint(view);
    }
    note(
      e.name === "NotFoundError"
        ? "No microphone found. Choose Use pad to play by touch or keyboard."
        : e.name === "NotAllowedError"
          ? "Mic blocked. Allow it in browser settings or choose Use pad."
          : e.message,
    );
    $("action").disabled = false;
  }
};
$("leave").onclick = async () => {
  if (
    view &&
    !["lobby", "final"].includes(view.phase) &&
    !confirm("Leave this match?")
  )
    return;
  ++epoch;
  lounge?.dispose();
  stopMic();
  source?.stop();
  clearInterval(interval);
  store(null);
  if (session)
    fetch(new URL("leave", base), {
      method: "POST",
      headers: {
        "X-Room": session.code,
        "X-Seat": session.key,
      },
      body: "{}",
      keepalive: true,
    }).catch(() => {});
  location.reload();
};
let targetKey="",lockedTarget="";
function showTargets(s) {
  const index=s.spins?.[s.me]??s.fx[s.me];
  const panel=$("target-panel"), list=$("targets");
  if(!isSabotage(index)||s.solo||s.players.length<2||s.target!==undefined||lockedTarget===s.match+"/"+s.round){panel.hidden=true;return;}
  panel.hidden=false;
  const id=s.match+"/"+s.round;
  if(targetKey===id)return;
  targetKey=id;list.replaceChildren();
  for(const q of [...s.players.filter(q=>q.id!==s.me),{id:"",name:"Skip"}]){
    const b=document.createElement("button");b.type="button";b.textContent=q.name;
    b.onclick=async()=>{
      for(const x of list.children)x.disabled=true;
      try{
        await request("target",{target:q.id});
        lockedTarget=id;s.target=q.id;panel.hidden=true;$("hint").textContent=q.id?"Secret sabotage locked!":"Sabotage skipped.";
      }catch(e){note(e.message);for(const x of list.children)x.disabled=false;}
    };
    list.append(b);
  }
}
const canvas = $("wave"),
  ctx = canvas.getContext("2d"),
  buf = new Float32Array(512);
let trace = [], lastFrame = 0,beepKey="",lastRoll=-1,lockKey="";
function updateScoreRoll(s,nowMs){
 const q=s.players.find(p=>p.id===s.order[s.i]),result=q?.scores[s.round-1];if(!result)return;
 const elapsed=Math.max(0,nowMs-s.at),raw=result.value||0,points=result.points||0,extra=points-raw;
 let display=Math.round(raw*Math.min(1,elapsed/1000));
 if(elapsed>1000&&extra>0){$("bonus-line").hidden=false;$("bonus-line").textContent="Bonus: +"+extra;display+=Math.round(extra*Math.min(1,(elapsed-1000)/600));}
 const tier=scoreTier(display);$("field").dataset.tier=tier;
 $("title").textContent=display+" / 100";
 const seat=document.querySelector('[data-seat="'+q.id+'"] .total');if(seat)seat.textContent=total(q)-points+display;
 if(display!==lastRoll&&elapsed<1600&&Math.floor(display/4)!==Math.floor(lastRoll/4)){sfx("tick",display);lastRoll=display;}
 const id=s.match+"/"+s.round+"/"+s.i;
 if(elapsed>=(extra>0?1600:1000)&&lockKey!==id){lockKey=id;const t=scoreTier(points);$("field").dataset.tier=t;if(elapsed<2600){stageFX($("vfx"),t,s.players.indexOf(q),s.players.length,reduce.matches);if(t==="low")sfx("splat");if(t==="high")sfx("cheer");}}
}
function voiceIndicators(){
 if(!view||local)return;
 for(const q of view.players){const e=document.querySelector('[data-seat="'+q.id+'"] .speaking');if(!e)continue;let active=chat?.speaking(q.id)||false;
 if(q.id===view.me&&chat?.open&&analyser){analyser.getFloatTimeDomainData(buf);active=Math.sqrt(buf.reduce((s,x)=>s+x*x,0)/buf.length)>.018;}
 e.hidden=!active;
 }
}
function frame(t) {
  requestAnimationFrame(frame);
  if (!view || document.hidden || t - lastFrame < 32) return;
  lastFrame = t;
  updateChat();
  const { seconds, progress } = clock(view, now()),
    ph = view.phase;
  if (ph === "count" && seconds){$("title").textContent=String(seconds);const id=view.match+"/"+view.round+"/"+seconds;if(beepKey!==id){beepKey=id;sfx("beep");}}
  if(ph==="take"&&progress>.22)$("title").textContent="";
  if(ph==="reveal")updateScoreRoll(view,now());
  voiceIndicators();
  if (view.end !== null && ph !== "seal") {
    if (
      (ph === "listen" || ph === "play") &&
      outputMeter &&
      audibleId !== didPlay
    ) {
      outputMeter.getFloatTimeDomainData(signal);
      if (signal.some((v) => Math.abs(v) > 0.003)) audibleId = didPlay;
    }
    const text =
      (ph === "take" && !padVolume
        ? "Recording · "
        : (ph === "listen" || ph === "play") &&
            audibleId &&
            audibleId === didPlay
          ? "Playing · "
          : "") +
      seconds +
      "s";
    if (previous !== text || !$("status").textContent) {
      $("status").textContent = text;
      previous = text;
    }
  }
  $("bar").style.transform = "scaleX(" + (1 - progress) + ")";
  const d = Math.min(2, devicePixelRatio),
    w = Math.round(canvas.clientWidth * d),
    h = Math.round(canvas.clientHeight * d);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  ctx.clearRect(0, 0, w, h);
  if (ph === "wheel") {
    const index = view.spins?.[view.me]??view.fx[view.me];
    const spin = spinState(index,progress,reduce.matches,view.end-view.at);
    drawWheel(ctx,w,h,spin);
    $("field").dataset.wheelResult = spin?.settled ? (spin.bonus?"bonus":"sabotage") : "spinning";
    if(spin?.settled && $("title").textContent !== badges[index]){
      $("label").textContent = spin.bonus ? "BONUS UNLOCKED" : "SABOTAGE!";
      $("title").textContent = badges[index];
      $("hint").textContent = isSabotage(index) && !view.solo && view.players.length>1 ? "Choose a player to sabotage next round." : notes[index];
    }
    if(spin?.settled)showTargets(view);
    return;
  }
  delete $("field").dataset.wheelResult;
  if (ph === "take" && analyser) {
    analyser.getFloatTimeDomainData(buf);
    const rms=Math.sqrt(buf.reduce((s,v)=>s+v*v,0)/buf.length);
    trace[Math.min(69,Math.floor(progress*70))]=rms;
    $("mic-level").style.width=(Math.min(1,rms*6)*100)+"%";
  } else trace = [];
  const cols = 70,
    p = w / (cols + 4);
  for (let i = 0; i < cols; i++) {
    const b =
      2 *
      Math.max(
        0,
        ...curve.slice(
          Math.floor((i * curve.length) / cols),
          Math.floor(((i + 1) * curve.length) / cols),
        ),
      );
    const a = curve.length
      ? Math.max(0.025, Math.min(1, b * 2.6))
      : 0.1 +
        0.55 *
          Math.pow(Math.sin(i * 0.17 + (reduce.matches ? 0 : t * 0.001)), 2) *
          Math.sin((Math.PI * i) / cols);
    ctx.fillStyle =
      "#3b91df";
    const y = h * 0.5,
      height = a * h * 0.64;
    ctx.fillRect((i + 2) * p, y - height / 2, p * 0.6, height);
    if (trace[i] !== undefined) {
      ctx.fillStyle = "#f74dbb";
      ctx.fillRect(
        (i + 2) * p,
        h * .5 - Math.max(2,h*.43*Math.min(1,trace[i]*6)),
        p * 0.65,
        Math.max(4,h*.86*Math.min(1,trace[i]*6)),
      );
    }
  }
  if(ph==="listen"||ph==="take"){const position=ph==="listen"?Math.min(1,(now()-view.at)/current(view).ms):progress;ctx.fillStyle="#ff454f";ctx.fillRect(p*2+position*p*70,0,Math.max(2,d*2),h);}
}
requestAnimationFrame(frame);
document.addEventListener("visibilitychange", async () => {
  if (!view) return;
  if(document.hidden){chat?.update(null);return;}
  if (!local)
    try {
      await sync();
    } catch {}
  else update();
  paint(view);
});
(async () => {
  session = read("parade");
  try {
    const res = await fetch(new URL("time", base), {
      cache: "no-store",
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok || !(await res.json()).now) throw Error();
    $("online").hidden = false;
    if (session) {
      await sync();
      local = false;
      openGame();
    }
  } catch {
    $("online").hidden = true;
    $("hosting").textContent =
      "Room service unavailable. Refresh to reconnect or play solo.";
  }
})();
